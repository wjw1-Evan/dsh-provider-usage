import AppKit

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
