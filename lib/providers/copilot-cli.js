// Explicit "copilot-cli" mode. One SDK stdio RPC against the current CLI
// login. No session creation, model, tools, repository or supplied token.
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { makeWindow, ProviderError, toIso } from "./common.js";

const MAX_OUTPUT = 128 * 1024;
const request = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "account.getQuota", params: {} });
const unavailable = () => new ProviderError("cli-unavailable", "Check your Copilot CLI version and login.");
const invalid = () => new ProviderError("invalid-response", "Invalid Copilot CLI quota response.");

async function installation(dirs) {
	const windows = process.platform === "win32";
	for (const dir of dirs) {
		const candidates = windows ? ["copilot.exe", "node_modules/@github/copilot/npm-loader.js"] : ["copilot"];
		for (const name of candidates) {
			const file = join(dir, name);
			try {
				if (!(await stat(file)).isFile()) continue;
				await access(file, windows ? constants.R_OK : constants.X_OK);
				// Never invoke a .cmd shim through a shell.
				return name.endsWith(".js") ? [process.execPath, file] : [file];
			} catch { /* Continue to the next absolute PATH entry. */ }
		}
	}
	throw new ProviderError("credential-unavailable", "Install Copilot CLI and sign in first.");
}

function runtimeEnv(dirs, cwd) {
	const env = {
		PATH: dirs.join(delimiter), GH_CONFIG_DIR: join(cwd, "gh"), GH_PROMPT_DISABLED: "1",
		GIT_TERMINAL_PROMPT: "0", GIT_CEILING_DIRECTORIES: cwd
	};
	// Exclude GH_TOKEN, GITHUB_TOKEN, COPILOT_* overrides, project settings
	// and node/shell startup hooks. The CLI itself owns the current login.
	for (const name of ["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SystemRoot", "TEMP", "TMP", "TMPDIR", "LANG"]) {
		if (process.env[name]) env[name] = process.env[name];
	}
	return env;
}

// StreamMessageReader uses byte counts. Accept split headers, fragmented
// UTF-8 and notifications before the reply, with a bound on total output.
function query(command, args, cwd, env) {
	return new Promise((resolveReply, reject) => {
		const child = spawn(command, [...args, "--headless", "--stdio", "--no-auto-update",
			"--no-custom-instructions", "--disable-builtin-mcps", "--disable-client-telemetry",
			"--sync-session=off", "--log-level", "none"], {
			cwd, env, windowsHide: true, shell: false, stdio: ["pipe", "pipe", "ignore"]
		});
		let done = false;
		const timer = setTimeout(() => finish(unavailable()), 12_000);
		function finish(error, result) {
			if (done) return;
			done = true;
			clearTimeout(timer);
			child.stdin.destroy();
			child.stdout.destroy();
			child.kill("SIGKILL");
			if (error) reject(error);
			else resolveReply(result);
		}
		const fail = () => finish(unavailable());
		child.once("error", fail);
		child.once("close", fail);
		child.stdin.on("error", fail);
		child.stdout.on("error", fail);
		const bytes = Buffer.alloc(MAX_OUTPUT);
		let start = 0, end = 0;
		child.stdout.on("data", chunk => {
			if (done) return;
			if (chunk.length > bytes.length - end) return finish(invalid());
			end += chunk.copy(bytes, end);
			while (start < end) {
				const frame = bytes.subarray(start, end);
				const split = frame.indexOf("\r\n\r\n");
				if (split < 0) {
					if (frame.length > 1024) finish(invalid());
					return;
				}
				if (split > 1024) return finish(invalid());
				const header = frame.toString("ascii", 0, split);
				const size = Number(/^Content-Length:[ \t]*(\d+)$/im.exec(header)?.[1]);
				if (!(size > 0 && size <= MAX_OUTPUT)) return finish(invalid());
				const next = split + 4 + size;
				if (frame.length < next) return;
				let message;
				try { message = JSON.parse(frame.toString("utf8", split + 4, next)); }
				catch { return finish(invalid()); }
				start += next;
				if (message?.jsonrpc !== "2.0") return finish(invalid());
				if (message.id !== 1 || message.method !== undefined) continue;
				if (message.error) return fail();
				return finish(null, message.result);
			}
		});
		child.stdin.write("Content-Length: " + Buffer.byteLength(request) + "\r\n\r\n" + request);
	});
}

function premiumWindow(result) {
	const row = result?.quotaSnapshots?.premium_interactions;
	if (!row || row.isUnlimitedEntitlement === true || row.entitlementRequests === -1) {
		throw new ProviderError("no-quota", "Copilot CLI did not report a limited premium request quota.");
	}
	const { entitlementRequests: cap, usedRequests, remainingPercentage, resetDate } = row;
	if (row.isUnlimitedEntitlement !== false || !Number.isSafeInteger(cap) || cap <= 0 ||
		!Number.isFinite(remainingPercentage) || remainingPercentage < 0 || remainingPercentage > 100 ||
		(usedRequests !== undefined && (!Number.isFinite(usedRequests) || usedRequests < 0))) throw invalid();
	const resetsAt = resetDate === undefined ? null : toIso(resetDate);
	if (resetDate !== undefined && (!resetsAt || Date.parse(resetsAt) <= Date.now())) throw invalid();
	const percent = 100 - remainingPercentage;
	const used = usedRequests ?? Number((cap * percent / 100).toFixed(8));
	return makeWindow("copilot-premium", percent, {
		labelKey: "window.copilot-premium", unit: "requests", used, cap,
		remaining: Math.max(0, cap - used), resetsAt, windowMs: null
	});
}

export async function readCopilotCli() {
	let cwd;
	try {
		const dirs = (process.env.PATH || "").split(delimiter)
			.filter(dir => isAbsolute(dir) && resolve(dir) !== process.cwd() && !/[\\/]node_modules[\\/]\.bin[\\/]?$/.test(dir));
		if (process.platform === "darwin") dirs.push("/opt/homebrew/bin", "/usr/local/bin");
		const [command, ...args] = await installation([...new Set(dirs)]);
		cwd = await mkdtemp(join(tmpdir(), "dsh-copilot-"));
		const result = await query(command, args, cwd, runtimeEnv(dirs, cwd));
		return {
			status: "ok", source: "copilot-cli", account: null, plan: null, balance: null,
			windows: [premiumWindow(result)], meta: null
		};
	} catch (error) {
		throw error instanceof ProviderError ? error : unavailable();
	} finally {
		if (cwd) await rm(cwd, { force: true, recursive: true }).catch(() => {});
	}
}
