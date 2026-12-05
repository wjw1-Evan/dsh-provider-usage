import AppKit
import Darwin
import WebKit

// DSH Provider Usage — native macOS shell.
//
// The Swift side owns the panel, the status item, and the Node child process.
// All provider data comes from the local server in desktop/server.mjs; the web
// page never talks to a provider directly and never sees credentials.

let showNotificationName = Notification.Name("com.dsh.provider-usage.desktop.show")

extension AppDelegate {
	// MARK: - Web view

	/// Installs (or replaces) the one user script that exposes the per-launch
	/// token to the panel as `window.__DSH_DESKTOP_TOKEN__`. Main frame only,
	/// at document start, so the page's first API call already carries it.
	func installTokenScript() {
		guard let webView, let literal = String(data: try! JSONEncoder().encode(serverToken), encoding: .utf8) else { return }
		let controller = webView.configuration.userContentController
		controller.removeAllUserScripts()
		controller.addUserScript(WKUserScript(
			source: "window.__DSH_DESKTOP_TOKEN__ = \(literal);",
			injectionTime: .atDocumentStart,
			forMainFrameOnly: true
		))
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
