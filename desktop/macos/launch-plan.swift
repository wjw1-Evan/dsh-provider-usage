import Foundation
import Darwin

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

struct LaunchPlan {
	let nodePath: String
	let serverPath: String
	let electron: Bool
	let version: String
}

struct LaunchFailure: Error {
	let message: String
}

private func readRuntimeInfo() -> RuntimeInfo? {
	let file = desktopDirectory().appendingPathComponent("runtime.json")
	guard let data = try? Data(contentsOf: file) else { return nil }
	return try? JSONDecoder().decode(RuntimeInfo.self, from: data)
}

func resolveLaunchPlan() throws -> LaunchPlan {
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
			"找不到本地服务脚本。请重新运行 npx dsh-multi-provider-usage install 安装桌面组件。",
			"The local server script is missing. Re-run npx dsh-multi-provider-usage install."
		))
	}
	guard isRegularFile(serverPath) else {
		throw LaunchFailure(message: localized(
			"本地服务脚本不存在：\(serverPath)\n请重新运行 npx dsh-multi-provider-usage install。",
			"The local server script does not exist: \(serverPath)\nRe-run npx dsh-multi-provider-usage install."
		))
	}
	// The shell runs this file with the user's credentials. It must live in the
	// app bundle or in the package directory the installer recorded, be a
	// regular file owned by this user (or root) that others cannot write.
	guard let server = trustedFileInfo(serverPath) else {
		throw LaunchFailure(message: localized(
			"本地服务脚本不可信（所有者或权限异常）：\(serverPath)\n请重新运行 npx dsh-multi-provider-usage install。",
			"The local server script is not trusted (owner or permissions): \(serverPath)\nRe-run npx dsh-multi-provider-usage install."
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
			"找不到 Node.js。请安装 Node 18 或更新版本，然后重新运行 npx dsh-multi-provider-usage install。\nNode.js was not found.",
			"Node.js was not found. Install Node 18 or newer, then re-run npx dsh-multi-provider-usage install."
		))
	}
	let electron = runtime?.nodeKind == "electron"
	let version = runtime?.version ?? (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? ""
	return LaunchPlan(nodePath: nodePath, serverPath: serverPath, electron: electron, version: version)
}
