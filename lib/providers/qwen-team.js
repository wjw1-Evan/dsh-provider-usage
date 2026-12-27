// Alibaba Cloud ModelStudio GetSubscriptionSeatDetails (2026-02-10).
// This single-purpose ACS3 signer accepts no caller-supplied host, action,
// path, extra query or request body. It never uses an ambient AccessKey.
import { createHash, createHmac, randomBytes } from "node:crypto";
import { acceptsQwenKey, cliUsage } from "./qwen.js";
import { fetchJson, finiteNumber, isTransientProviderError, makeWindow, ProviderError, toIso } from "./common.js";

const path = "/tokenplan/subscription/seat-detail";
const algorithm = "ACS3-HMAC-SHA256";
const digest = value => createHash("sha256").update(value, "utf8").digest("hex");

// https://www.alibabacloud.com/help/en/sdk/product-overview/v3-request-structure-and-signature
function signedHeaders(host, query, accessId, secret) {
	const payloadHash = digest("");
	const headers = {
		host,
		"x-acs-action": "GetSubscriptionSeatDetails",
		"x-acs-content-sha256": payloadHash,
		"x-acs-date": new Date().toISOString().slice(0, 19) + "Z",
		"x-acs-signature-nonce": randomBytes(16).toString("hex"),
		"x-acs-version": "2026-02-10"
	};
	const names = Object.keys(headers).sort();
	const signed = names.join(";");
	const canonical = names.map(name => name + ":" + headers[name] + "\n").join("");
	const request = ["GET", path, query, canonical, signed, payloadHash].join("\n");
	const signature = createHmac("sha256", secret).update(algorithm + "\n" + digest(request)).digest("hex");
	return {
		...headers,
		Authorization: algorithm + " Credential=" + accessId + ",SignedHeaders=" + signed + ",Signature=" + signature
	};
}

export async function readTeam(key, intl, fetchImpl = globalThis.fetch) {
	if (!acceptsQwenKey("QWEN_TOKEN_PLAN_TEAM_" + (intl ? "INTL" : "CN"), key)) {
		throw new ProviderError("invalid-credential", "Configure a seat ID and a Bailian profile or dedicated read-only ModelStudio AccessKey.");
	}
	const parts = key.trim().split(":");
	if (parts[0] === "bl") {
		const [, profile, seat] = parts;
		return teamReading(await cliUsage(profile, intl, seat), seat, "bailian-cli");
	}
	const [, seat, accessId, secret] = parts;
	const host = intl ? "modelstudio.ap-southeast-1.aliyuncs.com" : "modelstudio.cn-beijing.aliyuncs.com";
	const query = "SeatId=" + encodeURIComponent(seat);
	let report;
	try {
		report = await fetchJson(fetchImpl, "https://" + host + path + "?" + query, {
			method: "GET", headers: signedHeaders(host, query, accessId, secret)
		}, "Qwen Token Plan");
	} catch (error) {
		// In particular, signature mismatch diagnostics can include the signed
		// request and identity. Nothing from the error body may be delegated.
		const httpStatus = error.httpStatus;
		const reason = httpStatus === 401 || httpStatus === 403
			? "Check ModelStudio AccessKey and GetSubscriptionSeatDetails permission."
			: httpStatus ? "ModelStudio HTTP " + httpStatus
				: error.code === "network-error" ? "ModelStudio network error." : "Invalid ModelStudio response.";
		throw new ProviderError(error.code ?? "read-failed", reason, {
			httpStatus, transient: isTransientProviderError(error), retryAfterMs: error.retryAfterMs
		});
	}
	return teamReading(report, seat, "environment");
}

function teamReading(report, seat, source) {
	if (report?.Success !== true) throw new ProviderError("api-error", "ModelStudio did not return seat usage.");
	// Never fall back to another seat or include member names, IDs or email.
	const items = report.Data?.Items;
	const matches = Array.isArray(items) ? items.filter(row => row?.SeatId === seat) : [];
	if (matches.length !== 1) throw new ProviderError("seat-unavailable", "Check the selected Qwen seat and region.");
	const equities = matches[0].EquityList;
	const credits = Array.isArray(equities) ? equities.filter(row => row?.EquityType === "CREDITS") : [];
	const cycle = credits.length === 1 ? credits[0] : null;
	const cap = finiteNumber(cycle?.CycleTotalValue);
	const remaining = finiteNumber(cycle?.CycleSurplusValue);
	if (!(cap > 0) || remaining === null || remaining < 0 || remaining > cap) {
		throw new ProviderError("invalid-response", "Missing or inconsistent Qwen seat credits.");
	}
	// The schema describes milliseconds but the documented example uses seconds.
	const start = toIso(cycle.CycleStartTime);
	const end = toIso(cycle.CycleEndTime);
	const duration = Date.parse(end) - Date.parse(start);
	const used = cap - remaining;
	const window = makeWindow("billing-period", used / cap * 100, {
		labelKey: "window.billing-period", windowMs: duration > 0 ? duration : null,
		resetsAt: start && !(duration > 0) ? null : end, used, cap, remaining, unit: "credits"
	});
	return {
		status: "ok", source, account: null, plan: null, meta: null, balance: null, windows: [window]
	};
}
