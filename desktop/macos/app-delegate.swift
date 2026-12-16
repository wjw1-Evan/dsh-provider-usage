import AppKit
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuDelegate, WKScriptMessageHandler, WKNavigationDelegate {
	var statusItem: NSStatusItem?
	var panel: PanelWindow?
	var webView: WKWebView?
	var effectView: NSVisualEffectView?
	var dragMonitor: Any?
	var resizeGlobalMonitor: Any?
	var editingMonitor: Any?
	private var showObserver: NSObjectProtocol?
	var resizeSession: ResizeSession?
	var manualSize = UserDefaults.standard.bool(forKey: "PanelManualSize")
	/// Natural content height reported by the page. Manual height drags stop
	/// here once the content is fully visible; nil until the first report.
	var contentHeight: CGFloat?
	var settingsOpen = false

	var serverProcess: Process?
	var stdoutPipe: Pipe?
	var stderrPipe: Pipe?
	var startTimeout: DispatchWorkItem?
	var serverGeneration = 0
	var stdoutBuffer = ""
	var stderrBuffer = ""
	var serverPort: Int?
	/// Per-launch bearer token from the server's READY line. It is handed to the
	/// panel through a user script and is never written to the log file.
	var serverToken = ""
	var isQuitting = false
	var restartCount = 0
	var hasRevealedPanel = false
	var version = ""

	var toggleItem: NSMenuItem?
	var refreshItem: NSMenuItem?
	var settingsItem: NSMenuItem?
	var updateItem: NSMenuItem?
	var sizeItem: NSMenuItem?
	var restartItem: NSMenuItem?
	var quitItem: NSMenuItem?

	func applicationDidFinishLaunching(_ notification: Notification) {
		NSApp.setActivationPolicy(.accessory)
		buildMainMenu()
		buildStatusItem()
		buildPanel()
		installDragMonitor()
		installEditingMonitor()
		let center = DistributedNotificationCenter.default()
		showObserver = center.addObserver(forName: showNotificationName, object: nil, queue: .main) { [weak self] _ in
			self?.showPanel()
		}
		startServer()
	}

	func applicationWillTerminate(_ notification: Notification) {
		isQuitting = true
		if let observer = showObserver {
			DistributedNotificationCenter.default().removeObserver(observer)
			showObserver = nil
		}
		if let monitor = dragMonitor {
			NSEvent.removeMonitor(monitor)
			dragMonitor = nil
		}
		if let monitor = resizeGlobalMonitor {
			NSEvent.removeMonitor(monitor)
			resizeGlobalMonitor = nil
		}
		if let monitor = editingMonitor {
			NSEvent.removeMonitor(monitor)
			editingMonitor = nil
		}
		stopServer(waitForExit: true)
		// Break the AppDelegate ↔ WKWebView cycle the script-message handler
		// creates before the process exits.
		webView?.configuration.userContentController.removeScriptMessageHandler(forName: "dshDesktop")
		webView = nil
	}

	func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
		false
	}

	func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
		showPanel()
		return true
	}

	// MARK: - Main menu

	/// An accessory app shows no menu bar, but AppKit still routes standard
	/// editing key equivalents through `NSApp.mainMenu`. Without an Edit menu,
	/// a WKWebView text field accepts typing yet ignores Cmd+C/V/X/A/Z — paste
	/// included. The menu is invisible; it exists for those key equivalents.
	private func buildMainMenu() {
		let mainMenu = NSMenu()

		let appItem = NSMenuItem()
		let appMenu = NSMenu(title: localized("DSH 额度", "DSH Quota"))
		appMenu.addItem(
			withTitle: localized("关于 DSH 额度", "About DSH Quota"),
			action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
			keyEquivalent: ""
		)
		appMenu.addItem(NSMenuItem.separator())
		appMenu.addItem(
			withTitle: localized("退出 DSH 额度", "Quit DSH Quota"),
			action: #selector(NSApplication.terminate(_:)),
			keyEquivalent: "q"
		)
		appItem.submenu = appMenu
		mainMenu.addItem(appItem)

		let editItem = NSMenuItem()
		let editMenu = NSMenu(title: localized("编辑", "Edit"))
		editMenu.addItem(
			withTitle: localized("撤销", "Undo"),
			action: Selector(("undo:")),
			keyEquivalent: "z"
		)
		editMenu.addItem(
			withTitle: localized("重做", "Redo"),
			action: Selector(("redo:")),
			keyEquivalent: "Z"
		)
		editMenu.addItem(NSMenuItem.separator())
		editMenu.addItem(
			withTitle: localized("剪切", "Cut"),
			action: #selector(NSText.cut(_:)),
			keyEquivalent: "x"
		)
		editMenu.addItem(
			withTitle: localized("复制", "Copy"),
			action: #selector(NSText.copy(_:)),
			keyEquivalent: "c"
		)
		editMenu.addItem(
			withTitle: localized("粘贴", "Paste"),
			action: #selector(NSText.paste(_:)),
			keyEquivalent: "v"
		)
		editMenu.addItem(
			withTitle: localized("全选", "Select All"),
			action: #selector(NSText.selectAll(_:)),
			keyEquivalent: "a"
		)
		editItem.submenu = editMenu
		mainMenu.addItem(editItem)

		NSApp.mainMenu = mainMenu
	}

	/// The panel is a `.nonactivatingPanel`: it accepts typing while another
	/// app stays active, and in that state AppKit can skip menu key-equivalent
	/// dispatch. Send Cmd+V straight to the key window's responder chain so
	/// paste works whether or not the shell is the active app.
	private func installEditingMonitor() {
		editingMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
			guard let self, let panel = self.panel, panel.isKeyWindow else { return event }
			let flags = event.modifierFlags.intersection([.command, .shift, .option, .control])
			guard flags == .command, event.charactersIgnoringModifiers?.lowercased() == "v" else { return event }
			return NSApp.sendAction(#selector(NSText.paste(_:)), to: nil, from: nil) ? nil : event
		}
	}
}
