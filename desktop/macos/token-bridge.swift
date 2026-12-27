import AppKit
import WebKit

extension AppDelegate {
	func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
		// Only the panel page itself may drive the shell: the main frame served
		// from the local server, never an error page, a popup, or a subframe.
		guard message.name == "dshDesktop", message.frameInfo.isMainFrame, let port = serverPort else { return }
		let origin = message.frameInfo.securityOrigin
		let originHost = origin.host.lowercased()
		let originPort = origin.port
		guard origin.protocol == "http", originPort == port, originHost == "127.0.0.1" || originHost == "localhost" else {
			logLine("ignored script message from \(origin.protocol)://\(originHost):\(originPort)")
			return
		}
		guard let body = message.body as? [String: Any], let type = body["type"] as? String else {
			return
		}
		switch type {
		case "quota-alert":
			if let provider = body["provider"] as? String, let kind = body["kind"] as? String {
				deliverQuotaAlert(provider, kind)
			}
		case "resize":
			if let number = body["height"] as? NSNumber {
				logLine("resize requested: \(number.doubleValue)")
				resizePanel(to: number.doubleValue)
			}
		case "content-height":
			// The page reports its natural content height while the window is
			// manually sized; the drag uses it as the maximum, not the screen.
			if let number = body["height"] as? NSNumber, number.doubleValue.isFinite, number.doubleValue > 0 {
				contentHeight = CGFloat(number.doubleValue)
			}
		case "settings":
			if let number = body["open"] as? NSNumber {
				settingsOpen = number.boolValue
			}
		case "hide":
			hidePanel()
		case "panel-mode":
			if let mode = body["mode"] as? String {
				applyPanelMode(mode)
			}
		case "open-url":
			if let text = body["url"] as? String, let url = URL(string: text), let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" {
				NSWorkspace.shared.open(url)
			}
		default:
			break
		}
	}
}
