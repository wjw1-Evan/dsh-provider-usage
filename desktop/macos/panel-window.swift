import AppKit
import WebKit

let panelWidth: CGFloat = 384
private let initialPanelHeight: CGFloat = 600
let dragAreaHeight: CGFloat = 26
let minimumPanelWidth: CGFloat = 300
let maximumPanelWidth: CGFloat = 760
let minimumPanelHeight: CGFloat = 280

final class PanelWindow: NSPanel {
	override var canBecomeKey: Bool { true }
	override var canBecomeMain: Bool { false }
}

struct ResizeSession {
	let startFrame: NSRect
	let startMouse: NSPoint
}
extension AppDelegate {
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

	func buildPanel() {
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
		window.title = localized("DSH 额度", "DSH Quota")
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
		var visible = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
		let size = window.frame.size
		var origin = NSPoint(x: visible.maxX - size.width - 24, y: visible.maxY - size.height - 24)

		if defaults.object(forKey: "PanelTopLeftX") != nil, defaults.object(forKey: "PanelTopLeftY") != nil {
			let x = CGFloat(defaults.double(forKey: "PanelTopLeftX"))
			let top = CGFloat(defaults.double(forKey: "PanelTopLeftY"))
			let candidate = NSRect(x: x, y: top - size.height, width: size.width, height: size.height)
			// Clamp against the screen the panel was actually on, not the main
			// one: a panel parked on a second display must reopen there.
			var bestScreen: NSScreen?
			var bestArea: CGFloat = 0
			for screen in NSScreen.screens {
				let overlap = screen.visibleFrame.intersection(candidate)
				if overlap.isNull { continue }
				let area = overlap.width * overlap.height
				if area > bestArea {
					bestArea = area
					bestScreen = screen
				}
			}
			if let screen = bestScreen {
				visible = screen.visibleFrame
				origin = NSPoint(x: x, y: top - size.height)
			}
		}

		// A saved size can be larger than the screen the panel reopens on (a
		// tall panel from a big display reopening on a small one). Clamp the
		// size first: otherwise the position clamp's lower bound ends up above
		// its upper bound and `min(max(...))` pushes the panel off-screen.
		var targetSize = size
		targetSize.width = min(size.width, max(1, visible.width - 16))
		targetSize.height = min(size.height, max(1, visible.height - 16))
		if targetSize != size {
			window.setFrame(NSRect(origin: window.frame.origin, size: targetSize), display: true)
		}
		origin.x = max(visible.minX + 8, min(origin.x, visible.maxX - targetSize.width - 8))
		origin.y = max(visible.minY + 8, min(origin.y, visible.maxY - targetSize.height - 8))
		window.setFrameOrigin(origin)
	}

	func savePanelPosition() {
		guard let frame = panel?.frame else { return }
		let defaults = UserDefaults.standard
		defaults.set(Double(frame.minX), forKey: "PanelTopLeftX")
		defaults.set(Double(frame.maxY), forKey: "PanelTopLeftY")
	}

	func savePanelGeometry() {
		guard manualSize, let frame = panel?.frame else { return }
		let defaults = UserDefaults.standard
		defaults.set(true, forKey: "PanelManualSize")
		defaults.set(Double(frame.width), forKey: "PanelWidth")
		defaults.set(Double(frame.height), forKey: "PanelHeight")
	}

	func showPanel() {
		guard let panel else { return }
		// Show immediately instead of fading in. The app can be launched by
		// launchd before the desktop is ready (login item, locked screen); a
		// Core Animation fade may never run there and would leave the panel
		// invisible even though it is ordered in.
		panel.orderFrontRegardless()
		panel.makeKey()
		panel.alphaValue = 1
	}

	func hidePanel() {
		panel?.orderOut(nil)
	}

	func windowDidMove(_ notification: Notification) {
		savePanelPosition()
	}

	func windowDidResize(_ notification: Notification) {
		if resizeSession == nil { savePanelPosition() }
	}
}
