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

const profilePattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const seatPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

export function acceptsQwenKey(vendor, key) {
	if (typeof key !== "string") return false;
	const value = key.trim();
	if (/^QWEN_TOKEN_PLAN_INDIVIDUAL_(CN|INTL)$/.test(vendor)) {
		return value === "bl" || (value.startsWith("bl:") && profilePattern.test(value.slice(3))) || /^console:(?!sk-)\S+$/.test(value);
	}
	if (!/^QWEN_TOKEN_PLAN_TEAM_(CN|INTL)$/.test(vendor)) return false;
	if (/^seat:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[^\s:]+$/.test(value)) return true;
	const parts = value.split(":");
	return parts.length === 3 && parts[0] === "bl" && (!parts[1] || profilePattern.test(parts[1])) && seatPattern.test(parts[2]);
}

// An empty profile selects the CLI's active login. Never invoke a shell (including bl.cmd).
export async function cliUsage(profile, intl, seat = null) {
	if (typeof profile !== "string" || (profile && !profilePattern.test(profile)) ||
		(seat !== null && (typeof seat !== "string" || !seatPattern.test(seat)))) {
		throw new ProviderError("invalid-credential", "Invalid Bailian profile or seat.");
	}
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
	const config = profile ? ["--config", profile] : [];
	const region = intl ? "ap-southeast-1" : "cn-beijing";
	const args = seat === null
		? ["usage", "token-plan", ...config, "--console-site", intl ? "international" : "domestic", "--console-region", region]
		: ["token-plan", "list-seats", "--seat-id", seat, ...config];
	args.push("--output", "json");
	const signal = AbortSignal.timeout(14000);
	async function run(command) {
		try {
			const { stdout } = await promisify(execFile)(windows ? process.execPath : entry, windows ? [entry, ...command] : command,
				{ env, cwd: env.HOME || env.USERPROFILE, signal, maxBuffer: 128 * 1024, windowsHide: true });
			return JSON.parse(stdout);
		} catch {
			throw new ProviderError("cli-unavailable", "Check Bailian CLI installation, profile and login.");
		}
	}
	if (seat !== null) {
		// list-seats derives its region from the profile and has no region flag.
		const preview = await run([...args, "--dry-run"]);
		const endpoint = "https://modelstudio." + region + ".aliyuncs.com/tokenplan/subscription/seat-detail?SeatId=" + seat;
		if (preview?.endpoint !== endpoint || preview.query?.SeatId !== seat) {
			throw new ProviderError("cli-unavailable", "Check the Bailian profile region and selected seat.");
		}
	}
	return run(args);
}

export async function readPersonal(key, intl, fetchImpl) {
	const reading = { status: "ok", account: null, plan: null, balance: null, meta: null };
	if (!acceptsQwenKey("QWEN_TOKEN_PLAN_INDIVIDUAL_" + (intl ? "INTL" : "CN"), key)) {
		throw new ProviderError("invalid-credential", "Use a Bailian profile or console token.");
	}
	key = key.trim();
	if (key === "bl" || key.startsWith("bl:")) {
		return { ...reading, source: "bailian-cli", windows: personalWindows(await cliUsage(key.slice(3), intl)) };
	}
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
