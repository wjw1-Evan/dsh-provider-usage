// The read-only quota call used by Bailian CLI's "bl usage token-plan".
// Never send a model key to the Console or retry against a different region.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { fetchJson, finiteNumber, isTransientProviderError, makeWindow, ProviderError, toIso } from "./common.js";

const api = "zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage";
const intervals = [
	["per5Hour", "five-hour", 5], ["per1Day", "daily", 24],
	["per1Week", "weekly", 168], ["per7Day", "weekly", 168], ["per1Month", "monthly", null]
];

export function personalWindows(payload) {
	// Gateway and CLI versions wrap the same fields in one or more data layers.
	let row = payload;
	for (let depth = 0; depth < 6 && row && typeof row === "object"; depth++) {
		if (row.success === false || row.Success === false || row.errorCode || row.error) break;
		const windows = [];
		for (const [prefix, id, hours] of intervals) {
			const percent = finiteNumber(row[prefix + "Percentage"]);
			if (percent === null || percent < 0 || windows.some(w => w.key === id)) continue;
			windows.push(makeWindow(id, percent, {
				labelKey: "window." + id, resetsAt: toIso(row[prefix + "ResetTime"]), windowMs: hours ? hours * 3600000 : null
			}));
		}
		if (windows.length) return windows;
		row = row.DataV2 ?? row.data ?? row.Data ?? row.result ?? row.Result;
	}
	throw new ProviderError("invalid-response", "No Qwen personal quota. Check the subscription, region and console authorization.");
}

// An explicit bl:<name> selects a local login without copying its token.
// Run only the quota subcommand. Never invoke a shell (including bl.cmd).
async function cliUsage(profile, intl) {
	if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(profile)) throw new ProviderError("invalid-credential", "Invalid Bailian profile.");
	const env = {};
	for (const name of ["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PATH", "SystemRoot", "TEMP", "TMP", "TMPDIR",
		"LANG", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS"]) {
		if (process.env[name]) env[name] = process.env[name];
	}
	const dirs = (env.PATH || "").split(delimiter).filter(dir => isAbsolute(dir));
	if (process.platform === "darwin") dirs.push("/opt/homebrew/bin", "/usr/local/bin");
	const windows = process.platform === "win32";
	const entry = dirs.map(dir => windows ? join(dir, "node_modules/bailian-cli/dist/bailian.mjs") : join(dir, "bl")).find(existsSync);
	if (!entry) throw new ProviderError("credential-unavailable", "Install bailian-cli globally and sign in to the selected profile.");
	const args = ["usage", "token-plan", "--config", profile, "--console-site", intl ? "international" : "domestic",
		"--console-region", intl ? "ap-southeast-1" : "cn-beijing", "--output", "json"];
	try {
		const { stdout } = await promisify(execFile)(windows ? process.execPath : entry, windows ? [entry, ...args] : args,
			{ env, cwd: env.HOME || env.USERPROFILE, timeout: 14000, maxBuffer: 128 * 1024, windowsHide: true });
		return JSON.parse(stdout);
	} catch {
		throw new ProviderError("cli-unavailable", "Check Bailian CLI installation, profile and console login.");
	}
}

export async function readPersonal(key, intl, fetchImpl) {
	const reading = { status: "ok", account: null, plan: null, balance: null, meta: null };
	if (key.startsWith("bl:")) {
		return { ...reading, source: "bailian-cli", windows: personalWindows(await cliUsage(key.slice(3), intl)) };
	}
	if (!/^console:(?!sk-)\S+$/.test(key)) throw new ProviderError("invalid-credential", "Use a Bailian profile or console token.");
	const domain = intl ? "bailian-singapore-cs.alibabacloud.com" : "bailian-cs.console.aliyun.com";
	const action = intl ? "IntlBroadScopeAspnGateway" : "BroadScopeAspnGateway";
	const region = intl ? "ap-southeast-1" : "cn-beijing";
	const params = JSON.stringify({ Api: api, V: "1.0", Data: { cornerstoneParam: {
		protocol: "V2", console: "ONE_CONSOLE", productCode: "p_efm", switchUserType: 3, consoleSite: "BAILIAN_ALIYUN"
	} } });
	let payload;
	try {
		payload = await fetchJson(fetchImpl, "https://" + domain + "/cli/api.json?action=" + action
			+ "&product=sfm_bailian&api=" + encodeURIComponent(api), {
			method: "POST", headers: { Authorization: "Bearer " + key.slice("console:".length),
				"Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
			body: new URLSearchParams({ params, region }).toString()
		}, "Qwen Token Plan");
	} catch (error) {
		throw new ProviderError(error.code ?? "read-failed", "Qwen usage unavailable. Check console authorization and region.", {
			httpStatus: error.httpStatus, transient: isTransientProviderError(error), retryAfterMs: error.retryAfterMs
		});
	}
	return { ...reading, source: "environment", windows: personalWindows(payload) };
}
