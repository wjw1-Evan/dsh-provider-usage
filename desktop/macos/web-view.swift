import AppKit
import WebKit

private func htmlEscape(_ text: String) -> String {
	var result = text.replacingOccurrences(of: "&", with: "&amp;")
	result = result.replacingOccurrences(of: "<", with: "&lt;")
	result = result.replacingOccurrences(of: ">", with: "&gt;")
	result = result.replacingOccurrences(of: "\"", with: "&quot;")
	return result
}
extension AppDelegate {
	func loadUI(port: Int) {
		guard webView != nil, let url = URL(string: "http://127.0.0.1:\(port)/"), let healthURL = URL(string: "http://127.0.0.1:\(port)/api/health") else { return }
		// A reload must be able to surface a failure again; the flag only stops
		// the first successful page from being re-revealed on every navigation.
		hasRevealedPanel = false
		guard !serverToken.isEmpty else {
			showErrorPage(localized("本地服务没有提供访问令牌，请重新启动服务。", "The local service did not provide an access token. Restart the server."))
			return
		}
		logLine("loading UI on port \(port)")
		// The listening socket can be up before the first request is served, and a
		// page loaded too early would sit there unable to authenticate. Confirm the
		// API accepts the token before navigating the web view.
		var probe = URLRequest(url: healthURL)
		probe.setValue("Bearer \(serverToken)", forHTTPHeaderField: "Authorization")
		probe.timeoutInterval = 5
		let session = URLSession(configuration: URLSessionConfiguration.ephemeral)
		let task = session.dataTask(with: probe) { [weak self] _, response, _ in
			DispatchQueue.main.async {
				guard let self, self.serverPort == port else { return }
				if let http = response as? HTTPURLResponse, http.statusCode == 200 {
					var request = URLRequest(url: url)
					request.cachePolicy = .reloadIgnoringLocalCacheData
					request.timeoutInterval = 15
					self.webView?.load(request)
				} else {
					self.showErrorPage(localized("本地服务未通过健康检查。请从状态栏菜单选择“重新启动服务”。", "The local service failed its health check. Use “Restart Server” from the status menu."))
				}
			}
		}
		task.resume()
	}

	func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
		logLine("web view finished")
		settingsOpen = false
		webView.evaluateJavaScript("window.dshSetManualSize && window.dshSetManualSize(\(manualSize ? "true" : "false"))", completionHandler: nil)
		guard !hasRevealedPanel else { return }
		hasRevealedPanel = true
		showPanel()
	}

	func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
		guard !hasRevealedPanel else { return }
		showErrorPage(localized(
			"无法连接本地服务：\(error.localizedDescription)",
			"Could not connect to the local service: \(error.localizedDescription)"
		))
	}

	func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
		logLine("navigation failed: \(error.localizedDescription)")
	}

	func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
		guard !isQuitting else { return }
		// WebKit killed the content process (memory pressure, crash). The page
		// state is gone, so reload from the server; if there is no server
		// (it died underneath us) start one instead of leaving a blank panel.
		logLine("web content process terminated; reloading")
		if let port = serverPort {
			loadUI(port: port)
		} else {
			startServer()
		}
	}

	// The panel may only ever show pages from the local server. That holds for
	// every navigation type (link, script-initiated, form, reload) and for
	// subframes too, so an injected script cannot park a remote page in an
	// iframe. Plain link clicks to the outside world go to the default browser.
	func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
		guard let url = navigationAction.request.url else {
			decisionHandler(.cancel)
			return
		}
		let scheme = url.scheme?.lowercased() ?? ""
		if scheme == "about" && url.absoluteString == "about:blank" && navigationAction.targetFrame?.isMainFrame != false {
			decisionHandler(.allow)
			return
		}
		let host = (url.host ?? "").lowercased()
		if scheme == "http", let port = serverPort {
			let isLocal = (host == "127.0.0.1" || host == "localhost" || host == "::1") && (url.port ?? 80) == port
			if isLocal {
				decisionHandler(.allow)
				return
			}
		}
		// Plain http(s) link clicks leave for the default browser; everything
		// else (remote pages, subframes, script navigations) is cancelled.
		if scheme == "http" || scheme == "https" {
			logLine("blocked navigation to \(scheme)://\(host)")
			if navigationAction.navigationType == .linkActivated {
				NSWorkspace.shared.open(url)
			}
		}
		decisionHandler(.cancel)
	}

	// MARK: - Error page

	func showErrorPage(_ message: String) {
		let escaped = htmlEscape(message).replacingOccurrences(of: "\n", with: "<br>")
		let html = """
		<!doctype html>
		<html lang="zh-CN">
		<head>
		<meta charset="utf-8">
		<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
		<meta name="color-scheme" content="light dark">
		<style>
		:root { color-scheme: light dark; }
		html, body { height: 100%; margin: 0; }
		body {
			display: flex; align-items: center; justify-content: center; padding: 22px;
			font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
			background: transparent; color: #1c1c1e;
		}
		@media (prefers-color-scheme: dark) { body { color: #f2f2f7; } }
		.card {
			box-sizing: border-box; width: 100%; max-height: 90vh; overflow: auto;
			padding: 20px; border-radius: 16px;
			background: rgba(255,255,255,0.72); border: 1px solid rgba(0,0,0,0.12);
			backdrop-filter: blur(24px);
		}
		@media (prefers-color-scheme: dark) {
			.card { background: rgba(30,30,34,0.72); border-color: rgba(255,255,255,0.14); }
		}
		h1 { margin: 0 0 10px; font-size: 15px; }
		pre {
			margin: 10px 0; padding: 10px; border-radius: 8px; white-space: pre-wrap; word-break: break-word;
			background: rgba(0,0,0,0.06); font: 11px ui-monospace, SFMono-Regular, Menlo, monospace;
		}
		@media (prefers-color-scheme: dark) { pre { background: rgba(255,255,255,0.08); } }
		p { margin: 8px 0 0; font-size: 12px; line-height: 1.5; opacity: 0.8; }
		code { font: 11px ui-monospace, SFMono-Regular, Menlo, monospace; }
		</style>
		</head>
		<body>
		<div class="card">
			<h1>\(localized("无法启动 DSH 额度", "Could not start DSH Quota"))</h1>
			<pre>\(escaped)</pre>
			<p>\(localized("本地服务未能启动。请从状态栏菜单选择“重新启动服务”，或重新运行 <code>npx dsh-multi-provider-usage install</code>。", "Could not start the local service. Use the status bar menu to restart, or run <code>npx dsh-multi-provider-usage install</code> again."))</p>
		</div>
		</body>
		</html>
		"""
		webView?.loadHTMLString(html, baseURL: nil)
		showPanel()
	}
}
