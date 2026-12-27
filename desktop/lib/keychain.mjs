import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { loadDesktopConfig, normalizeDesktopConfig, saveDesktopConfig } from "./config.mjs";

export class KeychainAccessError extends Error {}

const helper = fileURLToPath(new URL("../../../MacOS/DSHQuotaKeychain", import.meta.url));

/** The helper lives alongside the Swift app, not at a path from runtime.json. */
export function nativeKeychain(operation, account, credentials) {
	if (!import.meta.url.endsWith("/Contents/Resources/desktop/lib/keychain.mjs")) {
		throw new Error("Saving credentials requires the native DSH Quota app");
	}
	const result = spawnSync(helper, [], {
		input: JSON.stringify({ operation, account, credentials }),
		env: {}, encoding: "utf8", timeout: 30000, stdio: ["pipe", "pipe", "ignore"]
	});
	if (result.status !== 0) throw new Error("macOS Keychain unavailable");
	if (operation === "read") return JSON.parse(result.stdout);
}

/**
 * Keychain access is lazy. Reuse a verified read for this server session;
 * changing the profile reference or saving a credential invalidates it.
 * Never pass a hydrated settings document to saveDesktopConfig.
 */
export function createDesktopVault(options, keychain = nativeKeychain) {
	let cached;
	function read(id) {
		const data = keychain("read", id);
		if (!isDeepStrictEqual(data, normalizeDesktopConfig({ credentials: data }).credentials)) {
			throw new Error("Invalid Keychain entry");
		}
		return data;
	}
	function load() {
		const state = loadDesktopConfig(options);
		const id = state.config.keychainId;
		if (!id) return state;
		try {
			if (cached?.id !== id) cached = { id, credentials: read(id) };
			state.config.credentials = { ...state.config.credentials, ...cached.credentials };
			return state;
		} catch {
			// A locked vault must not silently switch to another account.
			throw new KeychainAccessError("Cannot read DSH Quota credentials. Unlock macOS Keychain and retry.");
		}
	}

	function saveCredential(ref, value, extraAccounts, accountPatch) {
		const { config, error } = loadDesktopConfig(options);
		if (error) throw new Error("Repair desktop.json before saving a credential.");
		if (extraAccounts !== undefined) config.extraAccounts = extraAccounts;
		// Metadata and credential must be committed together, never write back
		// a hydrated document containing other providers' in-memory values.
		if (accountPatch) Object.assign(config, accountPatch);
		const id = config.keychainId || randomUUID();
		const previous = config.keychainId ? read(id) : {};
		const credentials = { ...config.credentials, ...previous };
		if (value === "") delete credentials[ref];
		else credentials[ref] = value;
		if (!config.keychainId && !Object.keys(credentials).length) {
			return saveDesktopConfig({ ...config, credentials }, options);
		}
		cached = undefined;
		keychain(config.keychainId ? "update" : "create", id, credentials);
		try {
			if (!isDeepStrictEqual(read(id), credentials)) throw new Error("Keychain verification failed");
			if (accountPatch || extraAccounts !== undefined || !config.keychainId || Object.keys(config.credentials).length) {
				// Replace legacy plaintext only after the new item is readable.
				saveDesktopConfig({ ...config, keychainId: id, credentials: {} }, options);
			}
		} catch (error) {
			if (config.keychainId) keychain("update", id, previous);
			else keychain("remove", id);
			throw error;
		}
		cached = { id, credentials };
		return { ...config, keychainId: id, credentials };
	}
	return { load, saveCredential };
}
