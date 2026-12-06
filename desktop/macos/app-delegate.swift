import AppKit
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuDelegate, WKScriptMessageHandler, WKNavigationDelegate {
	var statusItem: NSStatusItem?
	var panel: PanelWindow?
	var webView: WKWebView?
	var effectView: NSVisualEffectView?
	var dragMonitor: Any?
	var resizeGlobalMonitor: Any?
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
		buildStatusItem()
		buildPanel()
		installDragMonitor()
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
		stopServer()
	}

	func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
		false
	}

	func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
		showPanel()
		return true
	}
}
