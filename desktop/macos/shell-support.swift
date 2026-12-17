import Foundation
import Darwin

func localized(_ chinese: String, _ english: String) -> String {
	let code = Locale.preferredLanguages.first ?? "en"
	return code.hasPrefix("zh") ? chinese : english
}

private let logRotationBytes = 5 * 1024 * 1024
let sIfmt: mode_t = 0o170000
let sIfreg: mode_t = 0o100000
let sIfdir: mode_t = 0o040000

func logLine(_ message: String) {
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
	// O_CREAT's mode only applies to a new file: an older log left at 0644
	// keeps its wider permissions unless the open descriptor is tightened.
	if (info.st_mode & 0o777) != 0o600 {
		_ = fchmod(descriptor, 0o600)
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

func desktopDirectory() -> URL {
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

func ensureDirectory(_ url: URL) {
	try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
}
