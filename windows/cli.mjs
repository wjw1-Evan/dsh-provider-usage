#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

if (process.platform !== "win32") {
	console.error("DSH Quota for Windows requires Windows PowerShell and Node 22+.");
	process.exitCode = 1;
} else {
	const shell = join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
	const args = ["-NoProfile", "-STA", "-File", fileURLToPath(new URL("./panel.ps1", import.meta.url)), "-NodePath", process.execPath];
	if (process.argv.includes("--smoke-test")) args.push("-SmokeTest");
	const result = spawnSync(shell, args, { stdio: "inherit" });
	if (result.error) console.error(result.error.message);
	process.exitCode = result.status ?? 1;
}
