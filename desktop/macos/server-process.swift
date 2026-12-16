import Foundation
import Darwin

extension AppDelegate {
	// MARK: - Server process

	func startServer() {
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
				"本地服务无法启动（退出码 \(status)）。\n\(details.isEmpty ? "" : details + "\n")请重新运行 npx dsh-multi-provider-usage install。",
				"The local service failed to start (exit code \(status)).\n\(details.isEmpty ? "" : details + "\n")Re-run npx dsh-multi-provider-usage install."
			))
		}
	}

	func stopServer(waitForExit: Bool = false) {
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
				if waitForExit {
					// On the quit path the main queue stops right after this
					// call, so an asyncAfter escalation would never run: wait
					// briefly here and then kill. `process.isRunning` (not
					// kill(pid, 0)) avoids racing a recycled PID.
					let deadline = Date().addingTimeInterval(1.5)
					while process.isRunning && Date() < deadline {
						Thread.sleep(forTimeInterval: 0.05)
					}
					if process.isRunning {
						_ = kill(process.processIdentifier, SIGKILL)
					}
				} else {
					// Node exits on SIGTERM promptly, but a wedged child must not
					// outlive the shell (it would keep the port and the lock).
					DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
						if process.isRunning {
							_ = kill(process.processIdentifier, SIGKILL)
						}
					}
				}
			}
		}
		serverProcess = nil
		stdoutPipe = nil
		stderrPipe = nil
		serverPort = nil
	}
}
