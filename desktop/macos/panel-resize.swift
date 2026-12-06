import AppKit
import CoreGraphics
import WebKit

extension AppDelegate {
	func resizePanel(to rawHeight: Double) {
		guard rawHeight.isFinite else { return }
		// The auto height is the natural content height; remember it even when
		// the window is manual, so a later drag has a cap to stop at.
		if rawHeight > 0 { contentHeight = CGFloat(rawHeight) }
		guard let panel, !manualSize else { return }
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
		let screenMaxHeight = min(visible.height - 16, start.maxY - visible.minY - 8)
		// Stop growing once the content is fully visible; the page reports that
		// natural height. Fall back to the screen limit until the first report.
		let contentMaxHeight = contentHeight.map { max(minimumPanelHeight, $0) } ?? screenMaxHeight
		let maxHeight = max(minimumPanelHeight, min(screenMaxHeight, contentMaxHeight))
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

	func resetPanelSize() {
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

	func applyPanelMode(_ mode: String) {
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

	func installDragMonitor() {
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
}
