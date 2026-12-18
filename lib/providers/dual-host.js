// @ts-check
/**
 * dsh-multi-provider-usage — the two-host read shared by the vendors that sell
 * one coding plan on an international and on a China host (Kimi Code, MiniMax).
 *
 * A key issued by one host is refused by the other, so the hosts themselves
 * answer "which plan does this machine own": the region setting decides which
 * host is asked first and, in auto mode, the harness's model route and then the
 * credential's name say which plan the chat traffic uses. The other host is
 * asked only when this one refused the key. A host that failed on the wire
 * (network, timeout, 5xx, 429, redirect) or answered something unusable ends
 * the read at once: the credential is never forwarded on such a failure.
 *
 * `config.baseUrl` is validated before any credential is sent (https, or http
 * on a loopback host; no user info, query or fragment); an invalid one is
 * dropped and reported through `warn`, so the probe order falls back to the
 * region setting.
 */

import { baseUrlLabel, isValidBaseUrl } from "../opencode-console.js";
import { isCredentialRefName, uniqueStrings } from "../util.js";
import { ProviderError, isTransientProviderError, redactSecrets, transportFields, warnSink } from "./common.js";

/** Host without the scheme, for compact failure messages. */
function hostLabel(baseUrl) {
	return String(baseUrl ?? "").replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/\/+$/, "");
}

/**
 * Human failure message for a two-host read: name every host that was probed,
 * not just the last one, and collapse identical answers into one sentence.
 * @param {string} name
 * @param {{ base: string, error: string }[]} failures
 */
export function dualHostFailureMessage(name, failures) {
	if (failures.length === 0) return `${name}: no endpoint answered`;
	// Transport errors carry the provider name already; the host is added here.
	const reason = (error) => {
		const prefix = error.startsWith(name + ":") ? name + ":" : error.startsWith(name + " ") ? name : "";
		return prefix === "" ? error : error.slice(prefix.length).replace(/^[\s:]+/, "");
	};
	if (failures.length === 1) return `${name} (${hostLabel(failures[0].base)}): ${reason(failures[0].error)}`;
	const unique = [...new Set(failures.map((failure) => reason(failure.error)))];
	const hosts = failures.map((failure) => hostLabel(failure.base));
	if (unique.length === 1) return `${name}: both ${hosts.join(" and ")} answered "${unique[0]}"`;
	return `${name}: ${failures.map((failure) => `${hostLabel(failure.base)}: ${reason(failure.error)}`).join("; ")}`;
}

/**
 * Hosts to probe, in order, for a region setting. An explicit base URL (or
 * the custom region) replaces the pair; a pinned region asks one host; auto
 * mode asks the hinted plan first.
 *
 * @param {{ region?: string, baseUrl?: string }} config
 * @param {{ intl: string, cn: string }} hosts
 * @param {"intl" | "cn"} defaultKind - auto mode's first host when nothing hints
 * @param {"intl" | "cn" | null} [hintKind]
 * @returns {string[]}
 */
export function dualHostBases(config, hosts, defaultKind, hintKind) {
	const explicit = typeof config.baseUrl === "string" ? config.baseUrl.trim().replace(/\/+$/, "") : "";
	if (config.region === "custom") return explicit === "" ? [] : [explicit];
	if (explicit !== "") return [explicit];
	if (config.region === "cn") return [hosts.cn];
	if (config.region === "intl") return [hosts.intl];
	const first = hintKind ?? defaultKind;
	return first === "cn" ? [hosts.cn, hosts.intl] : [hosts.intl, hosts.cn];
}

/**
 * Resolve the credential and read the quota from the first host that accepts
 * it. `probe` performs one host's read and either returns its windows or
 * throws; a throw it marks with `rejected` (or that `rejected` classifies)
 * means "this host does not know the key" and is the only failure that moves
 * the read on to the next host.
 *
 * @template T
 * @param {{
 *   name: string,
 *   config: { apiKeyEnv?: string, baseUrl?: string, region?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 *   refs?: string[],
 *   knownRefs: string[],
 *   defaultRef: string,
 *   baseUrlKey: string,
 *   hosts: { intl: string, cn: string },
 *   defaultKind: "intl" | "cn",
 *   kindOf: (base: string) => "intl" | "cn" | "custom",
 *   credentialKind: (ref: unknown) => "intl" | "cn" | null,
 *   regionHint?: (ref: string) => Promise<{ kind: "intl" | "cn", source?: string } | null> | { kind: "intl" | "cn", source?: string } | null,
 *   probe: (base: string, credential: { ref: string, value: string }) => Promise<T>,
 *   rejected: (error: unknown) => boolean,
 *   warn?: (message: string) => void,
 * }} input
 * @returns {Promise<{ credential: { ref: string, value: string }, base: string, kind: "intl" | "cn" | "custom", hint: { kind: "intl" | "cn", source: string } | null, value: T }>}
 */
export async function readDualHost(input) {
	const { name, config, resolveCredential, knownRefs, defaultRef, hosts, defaultKind, kindOf, credentialKind, probe, rejected } = input;
	const warn = warnSink(input.warn);
	// The host may order the refs from the configured model route, so a machine
	// carrying both plans reads the one its chat traffic uses. Direct callers
	// keep the configured ref first.
	const refs = uniqueStrings(Array.isArray(input.refs) ? input.refs : [config.apiKeyEnv, ...knownRefs]).filter(isCredentialRefName);
	const credential = await resolveCredential(refs);
	if (credential === null) {
		const primary = refs[0] ?? defaultRef;
		const alternatives = refs.filter((ref) => ref !== primary).slice(0, 2);
		throw new ProviderError(
			"no-credential",
			`${name}: no API key (set ${primary}${alternatives.length === 0 ? "" : ", or " + alternatives.join(" / ")})`,
			{ account: { ref: primary, id: null, name: "" } }
		);
	}

	// An invalid custom base never receives the key: it is dropped here, so the
	// probe order falls back to the configured region instead of sending
	// credentials to it.
	const explicitBase = typeof config.baseUrl === "string" && config.baseUrl.trim().length > 0;
	const baseValid = !explicitBase || isValidBaseUrl(config.baseUrl);
	if (explicitBase && !baseValid) {
		warn(`${input.baseUrlKey} ${baseUrlLabel(config.baseUrl)} is not a valid base URL (https only, or http on a loopback host; no user info, query or fragment) — ignoring it`);
	}
	/**
	 * Auto mode only: which plan to ask first. A pinned region or an explicit
	 * base URL already says it, and a broken loader falls back to the default
	 * probe order.
	 * @type {{ kind: "intl" | "cn", source: string } | null}
	 */
	let hint = null;
	const auto = config.region !== "intl" && config.region !== "cn" && config.region !== "custom";
	if (auto && !(explicitBase && baseValid)) {
		if (typeof input.regionHint === "function") {
			try {
				const answer = await input.regionHint(credential.ref);
				if (answer !== null && typeof answer === "object" && (answer.kind === "intl" || answer.kind === "cn")) {
					hint = { kind: answer.kind, source: typeof answer.source === "string" ? answer.source : "" };
				}
			} catch {
				// an unavailable loader only loses the hint, not the read
			}
		}
		// A direct caller (the desktop panel has no DSH loader) can still infer
		// the plan from the credential that actually resolved: a host-specific
		// name is asked first. The answering host still decides the badge below.
		if (hint === null) {
			const kind = credentialKind(credential.ref);
			if (kind !== null) hint = { kind, source: "credential" };
		}
	}

	const bases = dualHostBases(
		{ ...config, baseUrl: explicitBase && baseValid ? config.baseUrl : "" },
		hosts,
		defaultKind,
		hint === null ? null : hint.kind
	);
	if (bases.length === 0) {
		throw new ProviderError("no-endpoint", `${name}: custom region needs ${input.baseUrlKey}`, {
			account: { ref: credential.ref, id: null, name: "" }
		});
	}

	/** One failed probe; `kind` names the plan version for the aggregated message. */
	const failures = [];
	let lastError = null;
	for (const base of bases) {
		const kind = kindOf(base);
		try {
			return { credential, base, kind, hint, value: await probe(base, credential) };
		} catch (error) {
			lastError = error;
			failures.push({
				base,
				// A vendor may echo the credential in its answer; it never
				// reaches the message or the diagnostics (both are built from
				// this list).
				error: redactSecrets(error instanceof Error ? error.message : String(error), [credential.value]),
				transient: isTransientProviderError(error)
			});
			// Only a refused key justifies sending the credential to the next
			// host. One that failed any other way was never asked properly.
			if (!(rejected(error) || /** @type {{ rejected?: unknown }} */ (error)?.rejected === true)) break;
		}
	}

	// Only a read where every probed host failed on the wire is transient: one
	// refusal means the setup is wrong and the user has to see it, whatever the
	// last probe happened to return. Transport fields survive the re-throw so
	// the host classifies the same way `isTransientProviderError` would.
	const transient = failures.length > 0 && failures.every((failure) => failure.transient === true);
	throw new ProviderError(
		lastError instanceof ProviderError ? lastError.code : "read-failed",
		dualHostFailureMessage(name, failures),
		{
			account: { ref: credential.ref, id: null, name: "" },
			...transportFields(lastError),
			// Always explicit: a mixed read (one refusal, one wire failure) must
			// not inherit the last probe's transient code and hide the refusal.
			transient,
			// Every probed host's answer stays on the payload for diagnostics.
			meta: { attempts: failures }
		}
	);
}
