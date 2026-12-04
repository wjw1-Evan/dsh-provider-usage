import AppKit
import CoreGraphics
import Darwin
import WebKit

// DSH Provider Usage — native macOS shell.
//
// The Swift side owns the panel, the status item, and the Node child process.
// All provider data comes from the local server in desktop/server.mjs; the web
// page never talks to a provider directly and never sees credentials.

private let showNotificationName = Notification.Name("com.dsh.provider-usage.desktop.show")
private let panelWidth: CGFloat = 384
private let initialPanelHeight: CGFloat = 600
private let dragAreaHeight: CGFloat = 26
private let minimumPanelWidth: CGFloat = 300
private let maximumPanelWidth: CGFloat = 760
private let minimumPanelHeight: CGFloat = 280

private func localized(_ chinese: String, _ english: String) -> String {
	let code = Locale.preferredLanguages.first ?? "en"
	return code.hasPrefix("zh") ? chinese : english
}

private let logRotationBytes = 5 * 1024 * 1024
private let sIfmt: mode_t = 0o170000
private let sIfreg: mode_t = 0o100000
private let sIfdir: mode_t = 0o040000

private func logLine(_ message: String) {
	let stamp = ISO8601DateFormatter().string(from: Date())
	let line = "[shell] \(stamp) \(message)\n"
	guard let data = line.data(using: .utf8) else { return }
	FileHandle.standardError.write(data)
	// Finder/launchd launches have no stderr attached. Keep a small on-disk
	// trail so the status command and support reports can see shell failures.
	let directory = desktopDirectory()
	ensureDirectory(directory)
	appendLog(data, to: directory.appendingPathComponent("desktop.log"), rotate: true)
}

// Open with O_NOFOLLOW so a planted symlink cannot redirect the log (and
// whatever the shell writes into it) elsewhere, and write only to a regular
// file owned by the current user. Rotate once the file passes 5 MB.
private func appendLog(_ data: Data, to file: URL, rotate: Bool) {
	let descriptor = open(file.path, O_WRONLY | O_APPEND | O_CREAT | O_NOFOLLOW, mode_t(0o600))
	guard descriptor >= 0 else { return }
	var info = stat()
	guard fstat(descriptor, &info) == 0, (info.st_mode & sIfmt) == sIfreg, info.st_uid == getuid() else {
		close(descriptor)
		return
	}
	if Int(info.st_size) + data.count > logRotationBytes {
		close(descriptor)
		guard rotate else { return }
		let rotated = file.path + ".1"
		unlink(rotated)
		rename(file.path, rotated)
		appendLog(data, to: file, rotate: false)
		return
	}
	data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
		guard let base = raw.baseAddress, raw.count > 0 else { return }
		var offset = 0
		while offset < raw.count {
			let written = write(descriptor, base + offset, raw.count - offset)
			if written <= 0 { break }
			offset += written
		}
	}
	close(descriptor)
}

private func desktopDirectory() -> URL {
	let environment = ProcessInfo.processInfo.environment
	let fallback = URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true).appendingPathComponent(".dsh-provider-usage")
	if let override = environment["DSH_PROVIDER_USAGE_HOME"], !override.isEmpty {
		let expanded = (override as NSString).expandingTildeInPath
		if expanded.hasPrefix("/") {
			return URL(fileURLWithPath: expanded, isDirectory: true)
		}
		// A relative override is appended to the real home directory. Refuse any
		// traversal so a stray "../.." cannot move the log, runtime.json or the lock.
		if expanded.split(separator: "/").contains("..") || expanded.contains("\\") {
			return fallback
		}
		return URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true).appendingPathComponent(expanded)
	}
	return fallback
}

private func ensureDirectory(_ url: URL) {
	try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
}

private func isExecutableFile(_ path: String) -> Bool {
	var isDirectory: ObjCBool = false
	return FileManager.default.fileExists(atPath: path, isDirectory: &isDirectory) && !isDirectory.boolValue && FileManager.default.isExecutableFile(atPath: path)
}

private func isRegularFile(_ path: String) -> Bool {
	var isDirectory: ObjCBool = false
	return FileManager.default.fileExists(atPath: path, isDirectory: &isDirectory) && !isDirectory.boolValue
}

// Directories the shell accepts executables from: system package managers,
// and the user's own home (nvm, volta, fnm and friends install there).
private let trustedExecutablePrefixes = [
	"/opt/", "/usr/local/", "/usr/bin/", "/usr/sbin/", "/bin/", "/sbin/", "/Library/"
]

/// Files the shell runs with the user's credentials must be regular files
/// that neither group nor others can write, owned by this user or root,
/// judged after resolving symlinks (Homebrew's bin/node is one).
private func trustedFileInfo(_ path: String) -> (path: String, info: stat)? {
	let resolved = URL(fileURLWithPath: path).resolvingSymlinksInPath().path
	var info = stat()
	guard stat(resolved, &info) == 0 else { return nil }
	guard (info.st_mode & sIfmt) == sIfreg, info.st_mode & 0o022 == 0, info.st_uid == getuid() || info.st_uid == 0 else { return nil }
	return (resolved, info)
}

private func isUnderTrustedPrefix(_ resolved: String) -> Bool {
	let home = NSHomeDirectory() + "/"
	return resolved.hasPrefix(home) || trustedExecutablePrefixes.contains { resolved.hasPrefix($0) }
}

private func isTrustedExecutable(_ path: String) -> Bool {
	guard isExecutableFile(path), let info = trustedFileInfo(path) else { return false }
	return isUnderTrustedPrefix(info.path)
}

/// The .app bundle that owns an app-bundled runtime recorded by the installer.
/// runtime.json records it at install time; older files derive it from the
/// executable path (`…/X.app/Contents/MacOS/X`). Returns "" for a standalone
/// Node, which the prefix rules above already cover.
private func recordedNodeBundle(_ runtime: RuntimeInfo?) -> String {
	guard let runtime else { return "" }
	let explicit = runtime.nodeBundle?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
	if !explicit.isEmpty {
		let expanded = (explicit as NSString).expandingTildeInPath
		guard expanded.hasPrefix("/"), expanded.hasSuffix(".app") else { return "" }
		return URL(fileURLWithPath: expanded).resolvingSymlinksInPath().path
	}
	// Older runtime.json files record only the executable; derive the bundle.
	let text = (runtime.nodePath as NSString).expandingTildeInPath
	guard text.hasPrefix("/"), let range = text.range(of: ".app/Contents/"), range.lowerBound != text.startIndex else { return "" }
	let bundle = String(text[text.startIndex..<range.upperBound]).replacingOccurrences(of: "/Contents/", with: "")
	return URL(fileURLWithPath: bundle).resolvingSymlinksInPath().path
}

/// An app-bundled runtime is trusted only when the bundle that runtime.json
/// recorded, and the executable inside it, are owned by this user (or root) and
/// neither group nor others can write them. Bundles are never trusted by
/// location alone, so recording one does not whitelist /Applications at large.
private func isTrustedBundledExecutable(_ path: String, bundle: String) -> Bool {
	guard !path.isEmpty, !bundle.isEmpty, bundle.hasSuffix(".app"), isExecutableFile(path), let info = trustedFileInfo(path) else { return false }
	let root = URL(fileURLWithPath: bundle).resolvingSymlinksInPath().path
	guard root != "/", info.path == root || info.path.hasPrefix(root + "/") else { return false }
	var rootInfo = stat()
	guard stat(root, &rootInfo) == 0, rootInfo.st_mode & sIfmt == sIfdir, rootInfo.st_mode & 0o022 == 0, rootInfo.st_uid == getuid() || rootInfo.st_uid == 0 else { return false }
	return true
}

private struct RuntimeInfo: Decodable {
	let nodePath: String
	let nodeKind: String?
	let nodeBundle: String?
	let serverPath: String
	let packageDir: String?
	let appPath: String?
	let version: String?
	let installedAt: String?
}

private struct LaunchPlan {
	let nodePath: String
	let serverPath: String
	let electron: Bool
	let version: String
}

private struct LaunchFailure: Error {
	let message: String
}

private func readRuntimeInfo() -> RuntimeInfo? {
	let file = desktopDirectory().appendingPathComponent("runtime.json")
	guard let data = try? Data(contentsOf: file) else { return nil }
	return try? JSONDecoder().decode(RuntimeInfo.self, from: data)
}

private func resolveLaunchPlan() throws -> LaunchPlan {
	let runtime = readRuntimeInfo()
	let bundledServer = Bundle.main.resourceURL?.appendingPathComponent("desktop/server.mjs").path
	var serverPath = ""
	if let candidate = runtime?.serverPath, isRegularFile(candidate) {
		serverPath = candidate
	} else if let candidate = bundledServer, isRegularFile(candidate) {
		serverPath = candidate
	} else if let candidate = runtime?.serverPath, !candidate.isEmpty {
		serverPath = candidate
	}
	guard !serverPath.isEmpty else {
		throw LaunchFailure(message: localized(
			"找不到本地服务脚本。请重新运行 npm run desktop:install 安装桌面组件。",
			"The local server script is missing. Re-run npm run desktop:install."
		))
	}
	guard isRegularFile(serverPath) else {
		throw LaunchFailure(message: localized(
			"本地服务脚本不存在：\(serverPath)\n请重新运行 npm run desktop:install。",
			"The local server script does not exist: \(serverPath)\nRe-run npm run desktop:install."
		))
	}
	// The shell runs this file with the user's credentials. It must live in the
	// app bundle or in the package directory the installer recorded, be a
	// regular file owned by this user (or root) that others cannot write.
	guard let server = trustedFileInfo(serverPath) else {
		throw LaunchFailure(message: localized(
			"本地服务脚本不可信（所有者或权限异常）：\(serverPath)\n请重新运行 npm run desktop:install。",
			"The local server script is not trusted (owner or permissions): \(serverPath)\nRe-run npm run desktop:install."
		))
	}
	let packageDir = runtime?.packageDir.map { URL(fileURLWithPath: ($0 as NSString).expandingTildeInPath).resolvingSymlinksInPath().path } ?? ""
	let bundleRoot = Bundle.main.bundleURL.resolvingSymlinksInPath().path
	func inside(_ root: String) -> Bool { root != "/" && (server.path == root || server.path.hasPrefix(root + "/")) }
	guard inside(bundleRoot) || inside(packageDir) else {
		throw LaunchFailure(message: localized(
			"本地服务脚本位于未知位置：\(server.path)",
			"The local server script is outside the app bundle and the recorded package directory: \(server.path)"
		))
	}

	// The installer may record an app-bundled runtime (DSH's own Electron
	// binary, possibly under /Applications). Trust exactly the bundle
	// runtime.json recorded for it, never /Applications at large.
	let recordedBundle = recordedNodeBundle(runtime)
	var nodePath = runtime?.nodePath ?? ""
	if !isTrustedExecutable(nodePath), !isTrustedBundledExecutable(nodePath, bundle: recordedBundle) {
		let candidates = [
			ProcessInfo.processInfo.environment["DSH_NODE_EXECUTABLE"] ?? "",
			"/opt/homebrew/bin/node",
			"/usr/local/bin/node",
			"/usr/bin/node",
			"/opt/homebrew/opt/node/bin/node"
		]
		nodePath = candidates.first(where: { !$0.isEmpty && isTrustedExecutable($0) }) ?? ""
	}
	guard !nodePath.isEmpty else {
		throw LaunchFailure(message: localized(
			"找不到 Node.js。请安装 Node 18 或更新版本，然后重新运行 npm run desktop:install。\nNode.js was not found.",
			"Node.js was not found. Install Node 18 or newer, then re-run npm run desktop:install."
		))
	}
	let electron = runtime?.nodeKind == "electron"
	let version = runtime?.version ?? (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? ""
	return LaunchPlan(nodePath: nodePath, serverPath: serverPath, electron: electron, version: version)
}

private func htmlEscape(_ text: String) -> String {
	var result = text.replacingOccurrences(of: "&", with: "&amp;")
	result = result.replacingOccurrences(of: "<", with: "&lt;")
	result = result.replacingOccurrences(of: ">", with: "&gt;")
	result = result.replacingOccurrences(of: "\"", with: "&quot;")
	return result
}

private final class PanelWindow: NSPanel {
	override var canBecomeKey: Bool { true }
	override var canBecomeMain: Bool { false }
}

private struct ResizeSession {
	let startFrame: NSRect
	let startMouse: NSPoint
}

private final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuDelegate, WKScriptMessageHandler, WKNavigationDelegate {
	private var statusItem: NSStatusItem?
	private var panel: PanelWindow?
	private var webView: WKWebView?
	private var effectView: NSVisualEffectView?
	private var dragMonitor: Any?
	private var resizeGlobalMonitor: Any?
	private var showObserver: NSObjectProtocol?
	private var resizeSession: ResizeSession?
	private var manualSize = UserDefaults.standard.bool(forKey: "PanelManualSize")
	private var settingsOpen = false

	private var serverProcess: Process?
	private var stdoutPipe: Pipe?
	private var stderrPipe: Pipe?
	private var startTimeout: DispatchWorkItem?
	private var serverGeneration = 0
	private var stdoutBuffer = ""
	private var stderrBuffer = ""
	private var serverPort: Int?
	/// Per-launch bearer token from the server's READY line. It is handed to the
	/// panel through a user script and is never written to the log file.
	private var serverToken = ""
	private var isQuitting = false
	private var restartCount = 0
	private var hasRevealedPanel = false
	private var version = ""

	private var toggleItem: NSMenuItem?
	private var refreshItem: NSMenuItem?
	private var settingsItem: NSMenuItem?
	private var sizeItem: NSMenuItem?
	private var restartItem: NSMenuItem?
	private var quitItem: NSMenuItem?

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

	// MARK: - Status item

	private func buildStatusItem() {
		let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
		item.autosaveName = "com.dsh.provider-usage.desktop.status-item"
		if let button = item.button {
			if let image = NSImage(systemSymbolName: "gauge", accessibilityDescription: "Provider Usage") {
				image.isTemplate = true
				button.image = image
			} else {
				button.title = "DSH"
			}
			button.toolTip = "DSH Provider Usage"
		}

		let menu = NSMenu()
		menu.autoenablesItems = false
		menu.delegate = self

		let toggle = menuItem(localized("显示面板", "Show Panel"), #selector(togglePanel))
		toggleItem = toggle
		menu.addItem(toggle)

		let refresh = menuItem(localized("刷新用量", "Refresh Usage"), #selector(refreshUsage))
		refresh.keyEquivalent = "r"
		refresh.keyEquivalentModifierMask = [.command]
		refreshItem = refresh
		menu.addItem(refresh)

		let settings = menuItem(localized("设置…", "Settings…"), #selector(openSettings))
		settings.keyEquivalent = ","
		settings.keyEquivalentModifierMask = [.command]
		settingsItem = settings
		menu.addItem(settings)

		let size = menuItem(localized("恢复默认大小", "Reset Window Size"), #selector(resetWindowSize))
		sizeItem = size
		menu.addItem(size)

		menu.addItem(NSMenuItem.separator())
		// "Open in Browser" is gone on purpose: the local API now requires the
		// per-launch token that only this shell holds, so a browser tab could
		// never talk to the backend.

		let restart = menuItem(localized("重新启动服务", "Restart Server"), #selector(restartServer))
		restartItem = restart
		menu.addItem(restart)

		menu.addItem(NSMenuItem.separator())

		let quit = menuItem(localized("退出", "Quit"), #selector(quitApp))
		quit.keyEquivalent = "q"
		quit.keyEquivalentModifierMask = [.command]
		quitItem = quit
		menu.addItem(quit)

		item.menu = menu
		statusItem = item
	}

	private func menuItem(_ title: String, _ action: Selector) -> NSMenuItem {
		let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
		item.target = self
		return item
	}

	func menuWillOpen(_ menu: NSMenu) {
		if let toggleItem {
			toggleItem.title = (panel?.isVisible ?? false)
				? localized("隐藏面板", "Hide Panel")
				: localized("显示面板", "Show Panel")
		}
		let serverReady = serverPort != nil && webView?.url != nil
		refreshItem?.isEnabled = serverReady
		settingsItem?.isEnabled = true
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
		guard webView?.url != nil else {
			restartServer()
			return
		}
		webView?.evaluateJavaScript("window.dshRefresh && window.dshRefresh(true)", completionHandler: nil)
	}

	@objc private func openSettings() {
		showPanel()
		webView?.evaluateJavaScript("window.dshOpenSettings && window.dshOpenSettings()", completionHandler: nil)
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

	// MARK: - Panel

	private func initialPanelFrame() -> NSRect {
		let visible = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
		var width = panelWidth
		var height = initialPanelHeight
		if manualSize {
			let defaults = UserDefaults.standard
			let savedWidth = CGFloat(defaults.double(forKey: "PanelWidth"))
			let savedHeight = CGFloat(defaults.double(forKey: "PanelHeight"))
			if savedWidth.isFinite, savedWidth > 0 { width = savedWidth }
			if savedHeight.isFinite, savedHeight > 0 { height = savedHeight }
		}
		let maxWidth = max(minimumPanelWidth, min(maximumPanelWidth, visible.width - 16))
		let maxHeight = max(minimumPanelHeight, visible.height - 16)
		width = min(max(width, minimumPanelWidth), maxWidth)
		height = min(max(height, minimumPanelHeight), maxHeight)
		return NSRect(x: 0, y: 0, width: width, height: height)
	}

	private func buildPanel() {
		let frame = initialPanelFrame()
		let window = PanelWindow(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
		window.level = .floating
		window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
		window.isFloatingPanel = true
		window.hidesOnDeactivate = false
		window.isReleasedWhenClosed = false
		window.backgroundColor = .clear
		window.isOpaque = false
		// A native window shadow on a borderless, transparent panel shows up as
		// a gray 1px ring where the panel overlaps another window. The panel's
		// glass background already separates it from the desktop, so keep this
		// off and render a borderless, shadowless floating panel.
		window.hasShadow = false
		window.isMovable = true
		window.isMovableByWindowBackground = false
		// No show/scale animation: launchd can open the panel while the
		// screen is locked, and a suspended utility-window animation leaves
		// the panel stuck at ~90% scale until the display wakes.
		window.animationBehavior = .none
		window.delegate = self
		window.title = "DSH Provider Usage"
		window.alphaValue = 0

		let effect = NSVisualEffectView(frame: frame)
		effect.material = .popover
		effect.blendingMode = .behindWindow
		effect.state = .active
		effect.autoresizingMask = [.width, .height]
		effect.wantsLayer = true
		effect.layer?.cornerRadius = 18
		// Match the CSS panel's circular border-radius exactly. A different
		// corner curve leaves a hairline of the light effect view visible in
		// the four corners on light backgrounds.
		effect.layer?.cornerCurve = .circular
		effect.layer?.masksToBounds = true
		window.contentView = effect

		let configuration = WKWebViewConfiguration()
		configuration.websiteDataStore = .default()
		configuration.defaultWebpagePreferences.allowsContentJavaScript = true
		configuration.userContentController.add(self, name: "dshDesktop")

		let view = WKWebView(frame: effect.bounds, configuration: configuration)
		view.autoresizingMask = [.width, .height]
		view.navigationDelegate = self
		view.allowsBackForwardNavigationGestures = false
		view.allowsMagnification = false
		view.setValue(false, forKey: "drawsBackground")
		// Clip the web content itself to the same radius as the effect view.
		// CSS clipping alone can be bypassed by composited layers (the
		// settings sheet, backdrop filters), which showed up as white square
		// corners on light desktops.
		view.wantsLayer = true
		view.layer?.cornerRadius = 18
		view.layer?.cornerCurve = .circular
		view.layer?.masksToBounds = true
		if #available(macOS 12.0, *) {
			view.underPageBackgroundColor = .clear
		}
		effect.addSubview(view)

		restorePanelPosition(window)
		panel = window
		effectView = effect
		webView = view
	}

	private func restorePanelPosition(_ window: NSWindow) {
		let defaults = UserDefaults.standard
		let visible = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
		let size = window.frame.size
		var origin = NSPoint(x: visible.maxX - size.width - 24, y: visible.maxY - size.height - 24)

		if defaults.object(forKey: "PanelTopLeftX") != nil, defaults.object(forKey: "PanelTopLeftY") != nil {
			let x = CGFloat(defaults.double(forKey: "PanelTopLeftX"))
			let top = CGFloat(defaults.double(forKey: "PanelTopLeftY"))
			let candidate = NSRect(x: x, y: top - size.height, width: size.width, height: size.height)
			if NSScreen.screens.contains(where: { $0.visibleFrame.intersects(candidate) }) {
				origin = NSPoint(x: x, y: top - size.height)
			}
		}

		origin.x = min(max(origin.x, visible.minX + 8), visible.maxX - size.width - 8)
		origin.y = min(max(origin.y, visible.minY + 8), visible.maxY - size.height - 8)
		window.setFrameOrigin(origin)
	}

	private func savePanelPosition() {
		guard let frame = panel?.frame else { return }
		let defaults = UserDefaults.standard
		defaults.set(Double(frame.minX), forKey: "PanelTopLeftX")
		defaults.set(Double(frame.maxY), forKey: "PanelTopLeftY")
	}

	private func savePanelGeometry() {
		guard manualSize, let frame = panel?.frame else { return }
		let defaults = UserDefaults.standard
		defaults.set(true, forKey: "PanelManualSize")
		defaults.set(Double(frame.width), forKey: "PanelWidth")
		defaults.set(Double(frame.height), forKey: "PanelHeight")
	}

	private func showPanel() {
		guard let panel else { return }
		// Show immediately instead of fading in. The app can be launched by
		// launchd before the desktop is ready (login item, locked screen); a
		// Core Animation fade may never run there and would leave the panel
		// invisible even though it is ordered in.
		panel.orderFrontRegardless()
		panel.makeKey()
		panel.alphaValue = 1
	}

	private func hidePanel() {
		panel?.orderOut(nil)
	}

	private func resizePanel(to rawHeight: Double) {
		guard let panel, !manualSize else { return }
		guard rawHeight.isFinite else { return }
		let visible = panel.screen?.visibleFrame ?? NSScreen.main?.visibleFrame
		let maxHeight = max(260, (visible?.height ?? 900) - 24)
		let height = min(max(CGFloat(rawHeight), 180), maxHeight)
		let current = panel.frame
		if abs(current.height - height) < 0.5 { return }
		let top = current.maxY
		var next = NSRect(x: current.minX, y: top - height, width: current.width, height: height)
		if let visible {
			if next.minY < visible.minY + 8 {
				next.origin.y = visible.minY + 8
			}
			if next.maxY > visible.maxY - 8 {
				next.origin.y = visible.maxY - 8 - height
			}
		}
		panel.setFrame(next, display: true, animate: false)
		savePanelPosition()
	}

	private func isResizeHit(_ point: NSPoint) -> Bool {
		guard !settingsOpen, let frame = panel?.frame else { return false }
		// The visible grip lives at the right edge of the footer. Keep the hit
		// target slightly larger than the 12pt handle, but below the content.
		return point.x >= frame.width - 30 && point.y >= 0 && point.y <= 26
	}

	private func beginResize(atScreenPoint origin: NSPoint) {
		guard let panel else { return }
		if !manualSize {
			manualSize = true
			// Freeze the current content-fitted size as the starting point.
			savePanelGeometry()
		}
		// The mouse-down event is authoritative. NSEvent.mouseLocation can be
		// stale for synthetic clicks and for the very first event after launch.
		let startMouse = origin
		resizeSession = ResizeSession(startFrame: panel.frame, startMouse: startMouse)
		// The global monitor is only needed while a drag is in progress; a
		// permanent one keeps the shell subscribed to every app's mouse events.
		if resizeGlobalMonitor == nil { installResizeGlobalMonitor() }
		panel.makeKey()
		// Switch the page from content-height to viewport-height before the
		// first drag delta. Otherwise the footer would keep moving while the
		// native window is resized.
		webView?.evaluateJavaScript("window.dshSetManualSize && window.dshSetManualSize(true)", completionHandler: nil)
		logLine("resize started: \(Int(panel.frame.width))x\(Int(panel.frame.height)) at \(Int(startMouse.x)),\(Int(startMouse.y))")
	}

	private func handleResizeDrag(atScreenPoint mouse: NSPoint) {
		guard let session = resizeSession, let panel else { return }
		let dx = mouse.x - session.startMouse.x
		let dy = mouse.y - session.startMouse.y
		let start = session.startFrame
		let visible = panel.screen?.visibleFrame ?? NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
		let maxWidth = max(minimumPanelWidth, min(maximumPanelWidth, visible.maxX - 8 - start.minX))
		let maxHeight = max(minimumPanelHeight, min(visible.height - 16, start.maxY - visible.minY - 8))
		let width = min(max(start.width + dx, minimumPanelWidth), maxWidth)
		// Dragging the bottom-right grip downward reduces the screen-space y
		// delta, so the height grows as dy becomes negative.
		let height = min(max(start.height - dy, minimumPanelHeight), maxHeight)
		let next = NSRect(x: start.minX, y: start.maxY - height, width: width, height: height)
		panel.setFrame(next, display: true, animate: false)
	}

	private func finishResize() {
		guard resizeSession != nil, let panel else { return }
		resizeSession = nil
		releaseResizeGlobalMonitor()
		savePanelGeometry()
		savePanelPosition()
		logLine("resize finished: \(Int(panel.frame.width))x\(Int(panel.frame.height))")
	}

	private func releaseResizeGlobalMonitor() {
		if let monitor = resizeGlobalMonitor {
			NSEvent.removeMonitor(monitor)
			resizeGlobalMonitor = nil
		}
	}

	private func resetPanelSize() {
		guard let panel else { return }
		resizeSession = nil
		releaseResizeGlobalMonitor()
		manualSize = false
		let defaults = UserDefaults.standard
		defaults.set(false, forKey: "PanelManualSize")
		defaults.removeObject(forKey: "PanelWidth")
		defaults.removeObject(forKey: "PanelHeight")

		let visible = panel.screen?.visibleFrame ?? NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
		let top = panel.frame.maxY
		var frame = panel.frame
		frame.size.width = panelWidth
		frame.size.height = min(max(frame.height, minimumPanelHeight), max(minimumPanelHeight, visible.height - 16))
		frame.origin.y = top - frame.height
		frame.origin.x = min(max(frame.minX, visible.minX + 8), max(visible.minX + 8, visible.maxX - panelWidth - 8))
		frame.origin.y = min(max(frame.origin.y, visible.minY + 8), max(visible.minY + 8, visible.maxY - frame.height - 8))
		panel.setFrame(frame, display: true, animate: false)
		// Remove the fixed-height class, then let the page measure its content
		// and post a fresh auto height.
		webView?.evaluateJavaScript("window.dshSetManualSize && window.dshSetManualSize(false)", completionHandler: nil)
		savePanelPosition()
		logLine("window size reset")
	}

	private func applyPanelMode(_ mode: String) {
		guard let panel else { return }
		if mode == "desktop" {
			panel.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow)))
		} else {
			panel.level = .floating
		}
		logLine("panel mode: \(mode)")
	}

	private func installResizeGlobalMonitor() {
		// Local monitors do not see drags once the pointer leaves the panel.
		// Global monitors do see those events (and never events delivered to
		// this app, so they do not duplicate the local handler).
		resizeGlobalMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDragged, .leftMouseUp]) { [weak self] event in
			guard let self, self.resizeSession != nil else { return }
			if event.type == .leftMouseUp {
				self.finishResize()
			} else {
				self.handleResizeDrag(atScreenPoint: NSEvent.mouseLocation)
			}
		}
	}

	private func installDragMonitor() {
		dragMonitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .leftMouseDragged, .leftMouseUp]) { [weak self] event in
			guard let self else { return event }
			if self.resizeSession != nil {
				switch event.type {
				case .leftMouseDragged:
					if let panel = self.panel {
						self.handleResizeDrag(atScreenPoint: panel.convertPoint(toScreen: event.locationInWindow))
					}
					return nil
				case .leftMouseUp:
					self.finishResize()
					return nil
				default:
					break
				}
			}
			guard let panel = self.panel, panel.isVisible, event.window === panel else {
				return event
			}
			let point = event.locationInWindow
			if event.type == .leftMouseDown, self.isResizeHit(point) {
				if event.clickCount == 2 {
					self.resetPanelSize()
				} else {
					self.beginResize(atScreenPoint: panel.convertPoint(toScreen: point))
				}
				return nil
			}
			// Keep the settings header interactive: its close button sits inside
			// the top drag strip, and performDrag would swallow that click.
			if event.type == .leftMouseDown, !self.settingsOpen, point.y >= panel.frame.height - dragAreaHeight {
				panel.performDrag(with: event)
				return nil
			}
			return event
		}
	}

	func windowDidMove(_ notification: Notification) {
		savePanelPosition()
	}

	func windowDidResize(_ notification: Notification) {
		if resizeSession == nil { savePanelPosition() }
	}

	// MARK: - Web view

	/// Installs (or replaces) the one user script that exposes the per-launch
	/// token to the panel as `window.__DSH_DESKTOP_TOKEN__`. Main frame only,
	/// at document start, so the page's first API call already carries it.
	private func installTokenScript() {
		guard let webView, let literal = String(data: try! JSONEncoder().encode(serverToken), encoding: .utf8) else { return }
		let controller = webView.configuration.userContentController
		controller.removeAllUserScripts()
		controller.addUserScript(WKUserScript(
			source: "window.__DSH_DESKTOP_TOKEN__ = \(literal);",
			injectionTime: .atDocumentStart,
			forMainFrameOnly: true
		))
	}

	private func loadUI(port: Int) {
		guard webView != nil, let url = URL(string: "http://127.0.0.1:\(port)/"), let healthURL = URL(string: "http://127.0.0.1:\(port)/api/health") else { return }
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
		if scheme == "about" {
			decisionHandler(.allow)
			return
		}
		guard scheme == "http", let port = serverPort else {
			decisionHandler(.cancel)
			return
		}
		let host = (url.host ?? "").lowercased()
		let isLocal = (host == "127.0.0.1" || host == "localhost" || host == "::1") && (url.port ?? 80) == port
		if isLocal {
			decisionHandler(.allow)
			return
		}
		logLine("blocked navigation to \(scheme)://\(host)")
		if navigationAction.navigationType == .linkActivated {
			NSWorkspace.shared.open(url)
		}
		decisionHandler(.cancel)
	}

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
		case "resize":
			if let number = body["height"] as? NSNumber {
				logLine("resize requested: \(number.doubleValue)")
				resizePanel(to: number.doubleValue)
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

	// MARK: - Server process

	private func startServer() {
		guard !isQuitting else { return }
		if serverProcess != nil { return }

		let plan: LaunchPlan
		do {
			plan = try resolveLaunchPlan()
		} catch let failure as LaunchFailure {
			showErrorPage(failure.message)
			return
		} catch {
			showErrorPage(error.localizedDescription)
			return
		}
		version = plan.version

		serverGeneration += 1
		let generation = serverGeneration
		stdoutBuffer = ""
		stderrBuffer = ""

		let process = Process()
		process.executableURL = URL(fileURLWithPath: plan.nodePath)
		process.arguments = [plan.serverPath, "--port", "0", "--parent-pid", "\(getpid())"]

		var environment = ProcessInfo.processInfo.environment
		if plan.electron {
			environment["ELECTRON_RUN_AS_NODE"] = "1"
		}
		environment["DSH_PROVIDER_USAGE_DESKTOP"] = "1"
		let inheritedPath = environment["PATH"] ?? ""
		let searchPath = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
		environment["PATH"] = inheritedPath.isEmpty ? searchPath : searchPath + ":" + inheritedPath
		process.environment = environment
		process.currentDirectoryURL = URL(fileURLWithPath: plan.serverPath).deletingLastPathComponent()

		let outPipe = Pipe()
		let errPipe = Pipe()
		process.standardOutput = outPipe
		process.standardError = errPipe

		outPipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
			let data = handle.availableData
			if data.isEmpty { return }
			DispatchQueue.main.async {
				self?.consumeStdout(data, generation: generation)
			}
		}
		errPipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
			let data = handle.availableData
			if data.isEmpty { return }
			DispatchQueue.main.async {
				self?.consumeStderr(data, generation: generation)
			}
		}
		process.terminationHandler = { [weak self] finished in
			DispatchQueue.main.async {
				self?.handleServerExit(finished, generation: generation)
			}
		}

		do {
			try process.run()
		} catch {
			showErrorPage(localized(
				"无法启动 Node.js：\(error.localizedDescription)\n路径：\(plan.nodePath)",
				"Could not launch Node.js: \(error.localizedDescription)\nPath: \(plan.nodePath)"
			))
			return
		}

		serverProcess = process
		stdoutPipe = outPipe
		stderrPipe = errPipe
		logLine("server started: \(plan.nodePath) \(plan.serverPath)")

		let timeout = DispatchWorkItem { [weak self] in
			guard let self, self.serverGeneration == generation, self.serverPort == nil else { return }
			let details = self.stderrBuffer.trimmingCharacters(in: .whitespacesAndNewlines)
			self.stopServer()
			self.showErrorPage(localized(
				"本地服务启动超时。\n\(details.isEmpty ? "" : details + "\n")请从状态栏菜单选择“重新启动服务”。",
				"The local service did not start in time.\n\(details.isEmpty ? "" : details + "\n")Use “Restart Server” from the status menu."
			))
		}
		startTimeout = timeout
		DispatchQueue.main.asyncAfter(deadline: .now() + 20, execute: timeout)
	}

	private func consumeStdout(_ data: Data, generation: Int) {
		guard generation == serverGeneration else { return }
		stdoutBuffer += String(decoding: data, as: UTF8.self)
		while let newline = stdoutBuffer.firstIndex(of: "\n") {
			let line = String(stdoutBuffer[..<newline])
			stdoutBuffer.removeSubrange(stdoutBuffer.startIndex...newline)
			handleServerLine(line, generation: generation)
		}
	}

	private func consumeStderr(_ data: Data, generation: Int) {
		guard generation == serverGeneration else { return }
		let text = String(decoding: data, as: UTF8.self)
		logLine("server stderr: \(text.trimmingCharacters(in: .whitespacesAndNewlines))")
		stderrBuffer += text
		if stderrBuffer.count > 8_000 {
			stderrBuffer = String(stderrBuffer.suffix(8_000))
		}
	}

	private func handleServerLine(_ line: String, generation: Int) {
		guard generation == serverGeneration else { return }
		let prefix = "DSH_DESKTOP_READY "
		guard line.hasPrefix(prefix) else { return }
		let payload = String(line.dropFirst(prefix.count))
		guard let data = payload.data(using: .utf8) else { return }
		struct Ready: Decodable {
			let port: Int
			let pid: Int?
			let version: String?
			let token: String?
		}
		guard let ready = try? JSONDecoder().decode(Ready.self, from: data), ready.port > 0, ready.port <= 65535 else {
			return
		}
		// Only the READY line (stdout of our own child) carries the token. It is
		// kept in memory for the health probe and the user script, never logged.
		guard let token = ready.token, token.count >= 16 else {
			logLine("server ready line has no usable token; ignoring")
			return
		}
		serverToken = token
		serverPort = ready.port
		if let readyVersion = ready.version, !readyVersion.isEmpty {
			version = readyVersion
		}
		installTokenScript()
		startTimeout?.cancel()
		startTimeout = nil
		restartCount = 0
		logLine("server ready on port \(ready.port)")
		loadUI(port: ready.port)
	}

	private func handleServerExit(_ process: Process, generation: Int) {
		guard generation == serverGeneration else { return }
		let hadPort = serverPort != nil
		let status = process.terminationStatus
		let details = stderrBuffer.trimmingCharacters(in: .whitespacesAndNewlines)
		logLine("server exited with status \(status)")

		serverProcess = nil
		serverPort = nil
		startTimeout?.cancel()
		startTimeout = nil
		stdoutPipe?.fileHandleForReading.readabilityHandler = nil
		stderrPipe?.fileHandleForReading.readabilityHandler = nil
		stdoutPipe = nil
		stderrPipe = nil

		guard !isQuitting else { return }

		if hadPort && restartCount < 3 {
			restartCount += 1
			logLine("restarting server (attempt \(restartCount))")
			DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
				self?.startServer()
			}
			return
		}

		if hadPort {
			showErrorPage(localized(
				"本地服务已停止。\n\(details.isEmpty ? "" : details + "\n")请从状态栏菜单选择“重新启动服务”。",
				"The local service stopped.\n\(details.isEmpty ? "" : details + "\n")Use “Restart Server” from the status menu."
			))
		} else {
			showErrorPage(localized(
				"本地服务无法启动（退出码 \(status)）。\n\(details.isEmpty ? "" : details + "\n")请重新运行 npm run desktop:install。",
				"The local service failed to start (exit code \(status)).\n\(details.isEmpty ? "" : details + "\n")Re-run npm run desktop:install."
			))
		}
	}

	private func stopServer() {
		serverGeneration += 1
		startTimeout?.cancel()
		startTimeout = nil
		if let out = stdoutPipe?.fileHandleForReading {
			out.readabilityHandler = nil
		}
		if let err = stderrPipe?.fileHandleForReading {
			err.readabilityHandler = nil
		}
		if let process = serverProcess {
			process.terminationHandler = nil
			if process.isRunning {
				process.terminate()
				// Node exits on SIGTERM promptly, but a wedged child must not outlive
				// the shell (it would keep the port and the lock). Escalate after a
				// grace period.
				let pid = process.processIdentifier
				DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
					if kill(pid, 0) == 0 {
						_ = kill(pid, SIGKILL)
					}
				}
			}
		}
		serverProcess = nil
		stdoutPipe = nil
		stderrPipe = nil
		serverPort = nil
	}

	// MARK: - Error page

	private func showErrorPage(_ message: String) {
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
			<h1>无法启动 DSH Provider Usage</h1>
			<pre>\(escaped)</pre>
			<p>Could not start the local service. Use the status bar menu to restart, or run <code>npm run desktop:install</code> again.</p>
		</div>
		</body>
		</html>
		"""
		webView?.loadHTMLString(html, baseURL: nil)
		showPanel()
	}
}

// MARK: - Entry point

private var instanceLockDescriptor: Int32 = -1

private func acquireInstanceLock() -> Int32 {
	let directory = desktopDirectory()
	ensureDirectory(directory)
	let path = directory.appendingPathComponent("instance.lock").path
	let descriptor = open(path, O_CREAT | O_RDWR, S_IRUSR | S_IWUSR)
	if descriptor < 0 { return -1 }
	if flock(descriptor, LOCK_EX | LOCK_NB) != 0 {
		close(descriptor)
		return -2
	}
	return descriptor
}

let lockDescriptor = acquireInstanceLock()
if lockDescriptor == -2 {
	DistributedNotificationCenter.default().post(name: showNotificationName, object: nil, userInfo: nil)
	exit(0)
}
instanceLockDescriptor = lockDescriptor

let application = NSApplication.shared
private let delegate = AppDelegate()
application.delegate = delegate
application.setActivationPolicy(.accessory)
application.run()
