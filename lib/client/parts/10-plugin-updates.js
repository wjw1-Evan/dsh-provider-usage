		// ── DSH-managed updates ──────────────────────────────────────────────
		// This bundle only reports versions. Applying an update belongs to DSH:
		// its plugin manager owns the profile package files and is the single
		// writer, so the badge talks to that manager through the client `remote`
		// service when the host exposes it, and otherwise falls back to the
		// official Plugins panel or the npm page.
		const DSH_UPDATE_EVENT = "plugin-manager/update-state";

		/**
		 * How long one `updateBundle` answer may take. The RPC can stay pending
		 * forever when the host restarts or the plugin module reloads mid-call:
		 * the old transport drops the reply instead of rejecting it, and the
		 * badge then reads 「更新中…」 until the page is reloaded. A deadline turns
		 * that into an outcome the UI can explain. Generous on purpose, because
		 * a real install runs pnpm.
		 */
		const UPDATE_RPC_TIMEOUT_MS = 180_000;

		/** Rejection marker that separates our deadline from a host error. */
		const UPDATE_DEADLINE = Symbol("dsh-update-deadline");

		/** Settle `promise` at the latest after `timeoutMs`; a missing/0 delay waits forever. */
		function withUpdateDeadline(promise, timeoutMs) {
			if (!(timeoutMs > 0) || typeof setTimeout !== "function") return promise;
			return new Promise((resolve, reject) => {
				const timer = setTimeout(() => reject(UPDATE_DEADLINE), timeoutMs);
				const clear = () => {
					if (typeof clearTimeout === "function") clearTimeout(timer);
				};
				promise.then((value) => { clear(); resolve(value); }, (error) => { clear(); reject(error); });
			});
		}

		/** The plugin-manager remote surface of a Cordis client ctx, or null. */
		function dshUpdateApi(ctx) {
			if (!ctx || typeof ctx.get !== "function") return null;
			let remote;
			try {
				remote = ctx.get("remote");
			} catch (_error) {
				return null;
			}
			const manager = remote && remote.pluginManager;
			if (!manager || typeof manager.updateBundle !== "function") return null;
			return { remote, manager };
		}

		/** A request id keeps progress events of concurrent updates apart. */
		function newUpdateRequestId() {
			const cryptoImpl = typeof globalThis === "undefined" ? null : globalThis.crypto;
			if (cryptoImpl && typeof cryptoImpl.randomUUID === "function") {
				try {
					return cryptoImpl.randomUUID();
				} catch (_error) {
					// fall through to the timestamp form
				}
			}
			return "dpu-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
		}

		/**
		 * Update this bundle through DSH's plugin manager. The outcome is small and
		 * host-agnostic so the UI never has to read plugin-manager internals:
		 * `{ ok: true, restartRequired }` or
		 * `{ ok: false, reason: "unavailable" | "refused" | "failed" | "timeout", message }`.
		 *
		 * `options.timeoutMs` overrides the wait for an answer (tests / hosts that
		 * need a shorter deadline); the default keeps a lost reply from spinning.
		 */
		async function requestDshUpdate(ctx, version, onProgress, options) {
			const api = dshUpdateApi(ctx);
			if (api === null) return { ok: false, reason: "unavailable", message: "" };
			if (typeof version !== "string" || version.length === 0) return { ok: false, reason: "failed", message: "" };
			const timeoutMs = options && typeof options.timeoutMs === "number" ? options.timeoutMs : UPDATE_RPC_TIMEOUT_MS;
			const requestId = newUpdateRequestId();
			let off = null;
			if (typeof onProgress === "function" && typeof api.remote.$on === "function") {
				try {
					off = api.remote.$on(DSH_UPDATE_EVENT, (progress) => {
						if (!progress || progress.requestId !== requestId) return;
						onProgress({ requestId, step: progress.step });
					});
				} catch (_error) {
					// Forwarded events are optional: the RPC result still settles it.
					off = null;
				}
			}
			try {
				const answer = await withUpdateDeadline(api.manager.updateBundle(PACKAGE_NAME, version, { requestId }), timeoutMs);
				if (!answer || answer.ok !== true) {
					const message = answer && answer.error && typeof answer.error.message === "string" ? answer.error.message : "";
					return { ok: false, reason: "refused", message };
				}
				const value = answer.value && typeof answer.value === "object" ? answer.value : {};
				const result = value.result && typeof value.result === "object" ? value.result : null;
				const restore = value.restore && typeof value.restore === "object" ? value.restore : null;
				if (result === null || result.application === "failed" || result.application === "cancelled" || (restore !== null && restore.changed === true)) {
					const failed = (result && result.error) || (restore && restore.error) || null;
					const message = failed && typeof failed.message === "string" ? failed.message : "";
					return { ok: false, reason: "failed", message };
				}
				return { ok: true, restartRequired: result.application === "restart-required" };
			} catch (error) {
				// The plugin manager never answered: report it instead of leaving the
				// badge at 「更新中…」 forever. It may still be installing in the
				// background, so the message stays neutral (see update.failed.timeout).
				if (error === UPDATE_DEADLINE) return { ok: false, reason: "timeout", message: "" };
				return { ok: false, reason: "failed", message: error && typeof error.message === "string" ? error.message : "" };
			} finally {
				if (typeof off === "function") {
					try { off(); } catch (_error) { /* already disposed */ }
				}
			}
		}

		/** Badge text/title for the update flow; `run` is the local UI state. */
		function updateBadge(t, info, run) {
			const version = info && typeof info.latest === "string" ? info.latest : "";
			const phase = run && typeof run === "object" ? run.phase : null;
			const step = run && typeof run.step === "string" && (run.step === "removing" || run.step === "installing" || run.step === "restoring" || run.step === "checking") ? run.step : "checking";
			if (phase === "confirm") return { text: t("update.confirm"), title: t("update.confirm.title", { v: version }) };
			if (phase === "running") return { text: t("update.running"), title: t("update.step." + step) };
			if (phase === "done") return { text: t("update.done"), title: t("update.done.title", { v: version }) };
			if (phase === "restart") return { text: t("update.restart"), title: t("update.restart.title", { v: version }) };
			if (phase === "failed") {
				const message = typeof run.message === "string" ? run.message : "";
				let reason = message;
				// A deadline is this bundle's own verdict, not a host sentence.
				if (run && run.reason === "timeout") reason = t("update.failed.timeout");
				else if (/installed neither from a registry/i.test(message)) reason = t("update.failed.linked");
				else if (/is not a third-party package/i.test(message)) reason = t("update.failed.unmanaged");
				else if (/carries plugin management/i.test(message)) reason = t("update.failed.self");
				else if (/declares no semver/i.test(message)) reason = t("update.failed.noversion");
				if (reason === "") reason = t("update.failed.unknown");
				return { text: t("update.failed"), title: t("update.failed.title", { reason }) };
			}
			return { text: t("update.available", { v: version }), title: t("update.title", { v: version }) };
		}

		/**
		 * The badge for an install DSH cannot replace. A linked checkout (or an
		 * unpinned Git copy) is updated outside the profile — edit or pull the
		 * checkout, then restart DSH — so the badge carries the instruction
		 * instead of starting an update the plugin manager would refuse. An
		 * install source the host did not name (`managed` null or absent, e.g. an
		 * older plugin host or an unreadable profile) gets the panel hint for the
		 * same reason: the button it would offer must fail.
		 */
		function localUpdateBadge(t, update) {
			if (update && update.restartRequired === true) {
				return {
					kind: "restart",
					text: t("update.restartChip"),
					title: t("update.restartLocal.title", {
						installed: typeof update.installed === "string" ? update.installed : "",
						current: typeof update.current === "string" ? update.current : ""
					})
				};
			}
			const version = update && typeof update.latest === "string" ? update.latest : "";
			if (update && update.managed === false) {
				return {
					kind: "manual",
					text: t("update.manual", { v: version }),
					title: t("update.manual.title", { v: version })
				};
			}
			return {
				kind: "unverified",
				text: t("update.unverified", { v: version }),
				title: t("update.unverified.title", { v: version })
			};
		}

		/** Last resort: open the official Plugins panel, else the npm package page. */
		function openPluginUpdateTarget() {
			const ctx = pluginContext;
			if (ctx && typeof ctx.get === "function") {
				try {
					const navigation = ctx.get("pluginNavigation");
					if (navigation && typeof navigation.openBundle === "function") {
						navigation.openBundle(PACKAGE_NAME);
						return true;
					}
				} catch (_error) {
					// fall through to the npm page
				}
			}
			try {
				if (typeof window !== "undefined" && typeof window.open === "function") {
					window.open("https://www.npmjs.com/package/" + PACKAGE_NAME, "_blank", "noreferrer");
					return true;
				}
			} catch (_error) {
				return false;
			}
			return false;
		}

	// After a successful update the running Host still reports the old current
	// version until DSH restarts, so remember the version this browser already
	// applied and keep the badge quiet meanwhile. The marker also says whether
	// DSH still has to be restarted: the Host cannot know that for a registry
	// install, and without the flag a page reload would drop the reminder.
	const UPDATE_APPLIED_KEY = "dsh-multi-provider-usage.applied-update";
	// A version the user chose not to be told about again (Sparkle's "skip
	// this version"): the badge stays quiet until a newer release appears.
	const UPDATE_SKIPPED_KEY = "dsh-multi-provider-usage.skipped-update";

	/**
	 * The browser's localStorage (the collapse state reads it the same way), or
	 * null without one. Going through `window` keeps a bare host without a
	 * storage seat from ever touching a `localStorage` global.
	 */
	function localStore() {
		try {
			if (typeof window !== "undefined") return typeof window.localStorage === "undefined" ? null : window.localStorage;
			return typeof localStorage === "undefined" ? null : localStorage;
		} catch (_error) {
			return null;
		}
	}

	/** Read a string setting; "" when absent or unreadable. */
	function readLocalSetting(key) {
		const store = localStore();
		if (store === null) return "";
		try {
			const value = store.getItem(key);
			return typeof value === "string" ? value : "";
		} catch (_error) {
			return "";
		}
	}

	/** Write a string setting; an empty value removes it. Best effort. */
	function writeLocalSetting(key, value) {
		const store = localStore();
		if (store === null) return;
		try {
			if (value === "") store.removeItem(key);
			else store.setItem(key, value);
		} catch (_error) {
			// no storage (private mode): the setting simply does not persist
		}
	}

	/**
	 * The update this browser already applied — `{ version, restartRequired }`
	 * — or null. A marker written by an older build is the bare version and
	 * carries no restart flag.
	 */
	function readAppliedUpdate() {
		const raw = readLocalSetting(UPDATE_APPLIED_KEY);
		if (raw === "") return null;
		if (raw.charAt(0) === "{") {
			try {
				const parsed = JSON.parse(raw);
				if (parsed && typeof parsed === "object" && typeof parsed.v === "string" && parsed.v !== "") {
					return { version: parsed.v, restartRequired: parsed.r === true };
				}
			} catch (_error) {
				// fall through: not a marker this build wrote
			}
		}
		return { version: raw, restartRequired: false };
	}

	/** The version this browser already updated to, or "". */
	function readAppliedUpdateVersion() {
		const applied = readAppliedUpdate();
		return applied === null ? "" : applied.version;
	}

	/** Remember that this browser applied `version` (best effort). */
	function markUpdateApplied(version, restartRequired) {
		if (typeof version !== "string" || version === "") return;
		writeLocalSetting(UPDATE_APPLIED_KEY, JSON.stringify({ v: version, r: restartRequired === true }));
	}

	/** The version the user skipped, or "". */
	function readSkippedUpdateVersion() {
		return readLocalSetting(UPDATE_SKIPPED_KEY);
	}

	/** Stop advertising `version`; a newer release is still announced. */
	function skipUpdateVersion(version) {
		if (typeof version !== "string" || version === "") return;
		writeLocalSetting(UPDATE_SKIPPED_KEY, version);
	}

	/** Advertise the skipped version again. */
	function unskipUpdateVersion() {
		writeLocalSetting(UPDATE_SKIPPED_KEY, "");
	}

	/** Release notes of one version (the repository's `vX.Y.Z` tag). */
	function releaseNotesUrl(version) {
		return RELEASES_URL + "/tag/v" + String(typeof version === "string" ? version : "").replace(/^v/, "");
	}

		/**
		 * True when the balance failed in a way the user can fix by signing in
		 * again (no console token, an API-key-only login, or an expired grant).
		 * The host marks these with `meta.balanceSetup`; the message pattern
		 * keeps older host payloads working.
		 */
		function isBalanceSetupError(provider) {
			const setup = provider?.meta && typeof provider.meta.balanceSetup === "string" ? provider.meta.balanceSetup : "";
			if (setup === "no-credential" || setup === "api-key" || setup === "expired") return true;
			const message = provider?.meta && typeof provider.meta.balanceError === "string" ? provider.meta.balanceError : "";
			return /no console credential|opencode auth login|not an OpenCode Console session|expired or not a Console login/i.test(message);
		}

		/** Open the plugin settings from the balance chip (never toggles the card). */
		function activateBalanceSetup(event) {
			if (event) {
				if (typeof event.preventDefault === "function") event.preventDefault();
				if (typeof event.stopPropagation === "function") event.stopPropagation();
			}
			openPluginSettings();
		}

		/** Enter/Space activation for the keyboard-reachable balance chip. */
		function balanceSetupKeyDown(event) {
			if (event && (event.key === "Enter" || event.key === " " || event.key === "Spacebar")) activateBalanceSetup(event);
		}

		/** Follow the recharge link without toggling the provider card. */
		function rechargeClick(event) {
			if (event && typeof event.stopPropagation === "function") event.stopPropagation();
		}

		/** Idle backoff: consecutive identical payloads stretch the poll gap. */
		const POLL_STEPS_MS = [30_000, 45_000, 60_000, 90_000, 120_000];
		/** Follow-up cap: stop chasing a background refresh after 3 tries. */
		const STALE_FOLLOW_UPS_MAX = 3;

		/** Cross-component ping: a settings save asks the widget to reload now. */
		const usageRefreshStore = {
			listeners: new Set(),
			publish() {
				for (const listener of this.listeners) listener();
			},
			subscribe(listener) {
				this.listeners.add(listener);
				return () => this.listeners.delete(listener);
			}
		};

	/**
	 * The settings page's update row: what an update prompt is expected to
	 * carry (Sparkle, electron-updater) and a sidebar badge cannot — a link to
	 * the release notes, "skip this version", and the way back once skipped.
	 * The update itself still starts from the widget badge, which owns the
	 * two-click confirmation; the row only points there.
	 */
	function UpdateRow(props) {
		const t = props.t;
		const update = props.update && typeof props.update === "object" ? props.update : null;
		const version = update !== null && update.available === true
			&& typeof update.latest === "string" && update.latest !== "" ? update.latest : "";
		if (version === "") return null;
		const skipped = readSkippedUpdateVersion() === version;
		const change = (apply) => () => {
			apply(version);
			if (typeof props.onChanged === "function") props.onChanged();
		};
		const smallButton = { ...PS.button, ...PS.buttonSmall };
		return react_jsx_runtime.jsx("div", {
			style: PS.field,
			children: [
				react_jsx_runtime.jsx("div", {
					style: PS.row,
					children: [
						react_jsx_runtime.jsx("span", {
							style: PS.usageRowValue,
							children: skipped ? t("cfg.update.skipped", { v: version }) : t("cfg.update.available", { v: version })
						}, "text"),
						react_jsx_runtime.jsx("a", {
							style: PS.inviteLink,
							href: releaseNotesUrl(version),
							target: "_blank",
							rel: "noreferrer",
							children: t("cfg.update.notes")
						}, "notes"),
						react_jsx_runtime.jsx("button", {
							type: "button",
							className: "dpu-cfg-button",
							style: smallButton,
							onClick: skipped ? change(unskipUpdateVersion) : change(skipUpdateVersion),
							children: skipped ? t("cfg.update.unskip") : t("cfg.update.skip")
						}, "skip")
					]
				}, "row"),
				// Only a manager-owned install updates from the badge; a linked
				// checkout is told what to do by its own chip's tooltip.
				update.managed === true && !skipped
					? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.update.how") }, "how")
					: null
			]
		}, "update-row");
	}


	/**
	 * Local error boundary for the sidebar widget. The host's slot boundary is
	 * sticky (a crashed entry stays blank until the plugin is re-registered),
	 * so a render error is caught here instead: the card shows a retry control
	 * and remounts the widget on the next click. Only a real React has
	 * `Component`; the test harness has no class support and gets the bare
	 * widget (the boundary then simply is the widget).
	 */
	const WidgetBoundary = typeof react.Component === "function"
		? class WidgetBoundaryImpl extends react.Component {
			constructor(props) {
				super(props);
				this.state = { error: null };
			}

			static getDerivedStateFromError(error) {
				return { error };
			}

			componentDidCatch(error) {
				try {
					console.error("dsh-multi-provider-usage: widget crashed:", error);
				} catch (_error) {
					// logging is best-effort
				}
			}

			dismiss() {
				this.setState({ error: null });
			}

			render() {
				const error = this.state.error;
				if (error === null) return react.createElement(Widget, this.props);
				const t = this.props && typeof this.props.t === "function" ? this.props.t : fallbackT;
				return react_jsx_runtime.jsx("div", {
					className: "dpu-err dpu-retry",
					role: "button",
					tabIndex: 0,
					title: t("error.retry"),
					onClick: () => this.dismiss(),
					onKeyDown: (event) => {
						if (event && (event.key === "Enter" || event.key === " " || event.key === "Spacebar")) {
							if (typeof event.preventDefault === "function") event.preventDefault();
							this.dismiss();
						}
					},
					children: t("widget.crashed")
				});
			}
		}
		: Widget;
