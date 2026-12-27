import AppKit
import UserNotifications

private let alertsPreference = "QuotaAlertsEnabled"

extension AppDelegate {
	// MARK: - Status item

	func buildStatusItem() {
		let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
		item.autosaveName = "com.dsh.provider-usage.desktop.status-item"
		if let button = item.button {
			let name = localized("DSH 额度", "DSH Quota")
			if let image = NSImage(systemSymbolName: "gauge", accessibilityDescription: name) {
				image.isTemplate = true
				button.image = image
			} else {
				button.title = "DSH"
			}
			button.toolTip = name
		}

		let menu = NSMenu()
		menu.autoenablesItems = false
		menu.delegate = self

		let toggle = menuItem(localized("显示面板", "Show Panel"), #selector(togglePanel), symbol: "eye")
		toggleItem = toggle
		menu.addItem(toggle)

		let refresh = menuItem(localized("刷新用量", "Refresh Usage"), #selector(refreshUsage), symbol: "arrow.clockwise")
		refresh.keyEquivalent = "r"
		refresh.keyEquivalentModifierMask = [.command]
		refreshItem = refresh
		menu.addItem(refresh)

		let settings = menuItem(localized("设置…", "Settings…"), #selector(openSettings), symbol: "gearshape")
		settings.keyEquivalent = ","
		settings.keyEquivalentModifierMask = [.command]
		settingsItem = settings
		menu.addItem(settings)

		let alerts = menuItem(localized("余额与额度提醒", "Balance & Quota Alerts"), #selector(toggleQuotaAlerts(_:)), symbol: "bell")
		alerts.state = UserDefaults.standard.bool(forKey: alertsPreference) ? .on : .off
		menu.addItem(alerts)

		let update = menuItem(localized("检查更新…", "Check for Updates…"), #selector(checkForUpdates), symbol: "arrow.down.circle")
		updateItem = update
		menu.addItem(update)

		let size = menuItem(localized("恢复默认大小", "Reset Window Size"), #selector(resetWindowSize), symbol: "arrow.up.left.and.arrow.down.right")
		sizeItem = size
		menu.addItem(size)

		menu.addItem(NSMenuItem.separator())
		// "Open in Browser" is gone on purpose: the local API now requires the
		// per-launch token that only this shell holds, so a browser tab could
		// never talk to the backend.

		let restart = menuItem(localized("重新启动服务", "Restart Server"), #selector(restartServer), symbol: "arrow.clockwise.circle")
		restartItem = restart
		menu.addItem(restart)

		menu.addItem(NSMenuItem.separator())

		let quit = menuItem(localized("退出", "Quit"), #selector(quitApp), symbol: "power")
		quit.keyEquivalent = "q"
		quit.keyEquivalentModifierMask = [.command]
		quitItem = quit
		menu.addItem(quit)

		item.menu = menu
		statusItem = item
	}

	private func menuItem(_ title: String, _ action: Selector, symbol: String) -> NSMenuItem {
		let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
		item.target = self
		item.image = symbolImage(symbol)
		// Menu images stay at AppKit's default: `preferredImageVisibility` is a
		// macOS 27 SDK symbol, and a runtime `#available` does not make the app
		// compile with older Command Line Tools.
		return item
	}

	/// A template symbol sized to the menu row grid. Returns nil when the
	/// symbol is unavailable on this macOS version; the row then shows no icon
	/// rather than a broken placeholder.
	private func symbolImage(_ name: String) -> NSImage? {
		guard let image = NSImage(systemSymbolName: name, accessibilityDescription: nil) else { return nil }
		image.isTemplate = true
		image.size = NSSize(width: 16, height: 16)
		return image
	}

	func menuWillOpen(_ menu: NSMenu) {
		if let toggleItem {
			let visible = panel?.isVisible ?? false
			toggleItem.title = visible
				? localized("隐藏面板", "Hide Panel")
				: localized("显示面板", "Show Panel")
			toggleItem.image = symbolImage(visible ? "eye.slash" : "eye")
		}
		// The error page is loaded as about:blank, so a non-nil URL alone does
		// not prove the panel UI is live; only the local http page is ready.
		let serverReady = serverPort != nil && webView?.url?.scheme == "http"
		refreshItem?.isEnabled = serverReady
		settingsItem?.isEnabled = true
		updateItem?.isEnabled = serverReady
		sizeItem?.isEnabled = manualSize
		restartItem?.isEnabled = true
	}

	@objc private func togglePanel() {
		if panel?.isVisible ?? false {
			hidePanel()
		} else {
			showPanel()
		}
	}

	@objc private func refreshUsage() {
		guard webView?.url?.scheme == "http" else {
			restartServer()
			return
		}
		webView?.evaluateJavaScript("window.dshRefresh && window.dshRefresh(true)", completionHandler: nil)
	}

	@objc private func openSettings() {
		showPanel()
		webView?.evaluateJavaScript("window.dshOpenSettings && window.dshOpenSettings()", completionHandler: nil)
	}

	@objc private func checkForUpdates() {
		showPanel()
		webView?.evaluateJavaScript("window.dshCheckForUpdates && window.dshCheckForUpdates(true)", completionHandler: nil)
	}

	@objc private func resetWindowSize() {
		resetPanelSize()
	}


	@objc private func restartServer() {
		guard !isQuitting else { return }
		stopServer()
		restartCount = 0
		serverPort = nil
		DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
			self?.startServer()
		}
	}

	@objc private func quitApp() {
		isQuitting = true
		NSApp.terminate(nil)
	}
}

extension AppDelegate: UNUserNotificationCenterDelegate {
	// Only an explicit menu action may request permission. The panel bridge
	// cannot enable notifications or send arbitrary strings to the lock screen.
	@objc private func toggleQuotaAlerts(_ sender: NSMenuItem) {
		if sender.state == .on {
			UserDefaults.standard.set(false, forKey: alertsPreference)
			sender.state = .off
			return
		}
		sender.isEnabled = false
		UNUserNotificationCenter.current().requestAuthorization(options: [.alert]) { granted, error in
			DispatchQueue.main.async {
				sender.isEnabled = true
				let enabled = granted && error == nil
				UserDefaults.standard.set(enabled, forKey: alertsPreference)
				sender.state = enabled ? .on : .off
				if !enabled {
					let alert = NSAlert()
					alert.messageText = localized("未能启用提醒", "Could not enable alerts")
					alert.informativeText = localized("请在系统设置的通知中允许 DSH 额度发送通知，然后重试。", "Allow notifications for DSH Quota in System Settings, then try again.")
					alert.runModal()
				}
			}
		}
	}

	func deliverQuotaAlert(_ provider: String, _ kind: String) {
		// Native notification text stays fixed. Never place account aliases or
		// the web view's own copy on the lock screen.
		guard UserDefaults.standard.bool(forKey: alertsPreference), provider.count <= 48,
		      let vendor = provider.split(separator: ":", maxSplits: 1).first,
		      let name = ["deepseek": "DeepSeek", "opencode-go": "OpenCode GO",
		                  "opencode_go": "OpenCode GO", "command-code": "Command Code",
		                  "command_code": "Command Code", "glm": "GLM",
		                  "glm_cn": "GLM", "glm_intl": "GLM", "kimi": "Kimi Code",
		                  "kimi_cn": "Kimi Code", "kimi_intl": "Kimi Code",
		                  "minimax": "MiniMax", "minimax_cn": "MiniMax",
		                  "minimax_intl": "MiniMax", "openrouter": "OpenRouter",
		                  "vercel": "Vercel AI Gateway"][String(vendor)] else { return }
		let content = UNMutableNotificationContent()
		content.title = name
		switch kind {
		case "balance-low": content.body = localized("余额已降至提醒值。", "Balance reached your warning threshold.")
		case "balance-ok": content.body = localized("余额已回到提醒值以上。", "Balance is back above your warning threshold.")
		case "quota-low": content.body = localized("至少一个周期的额度已用 90% 或以上。", "At least one quota window is 90% used or higher.")
		case "quota-ok": content.body = localized("所有已报告周期的用量已低于 90%。", "All reported quota windows are below 90% usage.")
		default: return
		}
		let center = UNUserNotificationCenter.current()
		center.delegate = self
		let category = kind.hasPrefix("balance") ? "balance" : "quota"
		let request = UNNotificationRequest(identifier: provider + "." + category, content: content, trigger: nil)
		center.add(request) { error in
			if error != nil { logLine("Quota alert could not be delivered") }
		}
	}

	func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
	                            withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
		completionHandler(UserDefaults.standard.bool(forKey: alertsPreference) ? [.banner, .list] : [])
	}
}
