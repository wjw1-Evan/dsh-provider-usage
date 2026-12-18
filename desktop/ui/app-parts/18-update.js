	// ── app-only update badge and settings ────────────────────────────
	//
	// The macOS app checks npm for a newer dsh-multi-provider-usage release and
	// can hand the published package to its own installer. The DSH widget has a
	// separate update flow and is intentionally not involved here.

	function updateReasonText(reason) {
		if (reason === "development-build" || reason === "app-not-installed") return t("update.devBuild");
		if (reason === "bundle-version-mismatch") return t("update.bundleMismatch");
		if (reason === "build-tools-missing") return t("update.noBuildTools");
		if (reason === "update-in-progress") return t("update.inProgress");
		if (reason === "unsupported-platform") return t("update.unsupported", { reason: reason });
		return typeof reason === "string" ? reason : "";
	}

	function updateErrorMessage(code, fallback) {
		const key = "update.error." + (typeof code === "string" && code !== "" ? code : "update-failed");
		const label = t(key, { message: fallback || "" });
		return label === key ? (fallback || t("update.failed")) : label;
	}

	function renderUpdateSettings() {
		if (!UPDATE_VERSION) return;
		const app = state.settings && state.settings.app ? state.settings.app : null;
		UPDATE_VERSION.textContent = app && app.version ? app.version : "—";
		const data = state.update;
		let status = "";
		if (state.updatePhase === "checking") status = t("update.checking");
		else if (state.updatePhase === "running") status = t("update.running.title", { v: data && data.latest ? data.latest : "" });
		else if (state.updatePhase === "restart") status = t("update.restarting");
		else if (state.updatePhase === "failed") status = t("update.failed.title", { error: state.updateError || t("update.failed") });
		else if (data && data.available) {
			status = data.canApply
				? t("update.availableTitle", { v: data.latest })
				: t("update.unsupported", { reason: updateReasonText(data.reason) });
		} else if (data && data.error) {
			status = t("update.checkFailed", { error: data.error.message || data.error.code || "" });
		} else if (data && data.checkedAt) {
			status = t("update.upToDate", { v: data.current || "" });
		} else {
			status = t("settings.updateIdle");
		}
		if (UPDATE_STATUS) UPDATE_STATUS.textContent = status;
		if (UPDATE_CHECK) UPDATE_CHECK.disabled = state.updatePhase === "checking" || state.updatePhase === "running" || state.updatePhase === "restart";
	}

	function renderUpdate() {
		const data = state.update;
		const phase = state.updatePhase;
		const available = Boolean(data && data.available);
		const visible = available || phase === "running" || phase === "restart" || phase === "failed";
		if (UPDATE_BADGE) {
			UPDATE_BADGE.hidden = !visible;
			if (!visible) {
				UPDATE_BADGE.textContent = "";
				UPDATE_BADGE.title = "";
				UPDATE_BADGE.setAttribute("data-phase", "idle");
			} else {
				let text = "";
				let title = "";
				if (phase === "running") {
					text = t("update.running");
					title = t("update.running.title", { v: data.latest });
				} else if (phase === "restart") {
					text = t("update.restarting");
					title = t("update.restarting");
				} else if (phase === "failed") {
					text = t("update.failed");
					title = t("update.failed.title", { error: state.updateError || t("update.failed") });
				} else {
					text = t("update.available", { v: data.latest });
					title = data.canApply
						? t("update.availableTitle", { v: data.latest })
						: t("update.unsupported", { reason: updateReasonText(data.reason) });
				}
				UPDATE_BADGE.textContent = text;
				UPDATE_BADGE.title = title;
				UPDATE_BADGE.setAttribute("data-phase", phase);
				UPDATE_BADGE.setAttribute("aria-label", title || text);
			}
		}
		renderUpdateSettings();
		nativePostHeight();
	}

	async function checkForAppUpdate(force, options) {
		const manual = Boolean(options && options.manual);
		// A quiet check (the periodic one) only raises the badge: installing
		// while the user is working in the panel would restart it under them.
		const quiet = Boolean(options && options.quiet);
		if (state.updatePhase === "running" || state.updatePhase === "restart") return;
		state.updatePhase = "checking";
		state.updateError = null;
		renderUpdate();
		try {
			const data = await api("/api/update" + (force ? "?refresh=1" : ""));
			state.update = data;
			const job = data && data.job ? data.job : null;
			const jobRunning = job && ["starting", "downloading", "verifying", "extracting", "installing"].includes(job.phase);
			if (jobRunning) {
				// The app is restarting into an update that was already started;
				// follow its journal instead of starting a second install.
				state.updatePhase = "running";
				startUpdatePoll();
			} else if (job && job.phase === "failed") {
				state.updatePhase = "failed";
				state.updateError = job.message || t("update.failed");
			} else {
				state.updatePhase = data && data.available ? "available" : "idle";
				state.updateError = data && data.error ? (data.error.message || data.error.code || "") : null;
				// Every startup or user check installs on the spot; there is no
				// confirmation step. A quiet check waits for a click on the badge.
				if (data && data.available && data.canApply && !quiet) {
					await applyAppUpdate();
					return;
				}
			}
			if (manual && state.updatePhase !== "running") {
				if (state.updatePhase === "failed") showToast(t("update.failed.title", { error: state.updateError }));
				else if (data && data.available) showToast(t("update.availableTitle", { v: data.latest }));
				else if (data && data.error) showToast(t("update.checkFailed", { error: data.error.message || data.error.code || "" }));
				else showToast(t("update.upToDate", { v: data && data.current ? data.current : "" }));
			}
		} catch (error) {
			state.updatePhase = "idle";
			state.updateError = error && error.message ? error.message : String(error);
			if (manual) showToast(t("update.checkFailed", { error: state.updateError }));
		} finally {
			renderUpdate();
		}
	}

	function onUpdateBadgeClick() {
		if (state.updatePhase === "running") return;
		if (state.updatePhase === "restart") {
			showToast(t("update.restarting"));
			return;
		}
		if (state.updatePhase === "failed") {
			void checkForAppUpdate(true, { manual: true });
			return;
		}
		const data = state.update;
		if (!data || !data.available) return;
		if (!data.canApply) {
			showToast(updateReasonText(data.reason));
			openSettings();
			return;
		}
		void applyAppUpdate();
	}

	async function applyAppUpdate() {
		const data = state.update;
		if (!data || !data.available || !data.latest) return;
		if (state.updatePhase === "running" || state.updatePhase === "restart") return;
		state.updatePhase = "running";
		state.updatePollCount = 0;
		state.updatePollErrors = 0;
		state.updateError = null;
		renderUpdate();
		try {
			await api("/api/update", { method: "POST", body: { version: data.latest, confirm: true } });
			showToast(t("update.started", { v: data.latest }));
			startUpdatePoll();
		} catch (error) {
			// A local HTTP failure while the installer replaces the app usually
			// means the server went away; keep polling instead of claiming failure.
			if (error && typeof error.status === "number") {
				const code = error.payload && error.payload.error ? error.payload.error : "update-failed";
				state.updatePhase = "failed";
				state.updateError = updateErrorMessage(code, error.message || "");
				showToast(t("update.failed.title", { error: state.updateError }));
				renderUpdate();
			} else {
				state.updatePhase = "running";
				showToast(t("update.restarting"));
				startUpdatePoll();
			}
		}
	}

	function startUpdatePoll() {
		if (state.updatePollTimer) clearTimeout(state.updatePollTimer);
		state.updatePollTimer = setTimeout(async () => {
			state.updatePollTimer = null;
			if (state.updatePhase !== "running") return;
			try {
				const data = await api("/api/update");
				state.update = data;
				state.updatePollErrors = 0;
				const job = data && data.job ? data.job : null;
				if (job && job.phase === "failed") {
					state.updatePhase = "failed";
					state.updateError = job.message || t("update.failed");
					showToast(t("update.failed.title", { error: state.updateError }));
					renderUpdate();
					return;
				}
				// The runner is done or its journal is already gone (the new app
				// removes it on launch). Stop the 2 s poll instead of spinning
				// forever when the restart does not happen.
				if (job && job.phase === "installed") {
					state.updatePhase = "restart";
					showToast(t("update.restarting"));
					renderUpdate();
					return;
				}
				if (job === null) {
					state.updatePollCount = (state.updatePollCount || 0) + 1;
					if (state.updatePollCount >= 3) {
						state.updatePhase = "restart";
						showToast(t("update.restarting"));
						renderUpdate();
						return;
					}
				} else {
					state.updatePollCount = 0;
				}
				startUpdatePoll();
			} catch (error) {
				// The old server disappears while the installer replaces the app.
				// Keep polling for a while; if nothing comes back, end in the
				// failed phase (which keeps the retry path available) instead of
				// leaving the badge on "Updating…" forever.
				state.updatePollErrors = (state.updatePollErrors || 0) + 1;
				if (state.updatePollErrors >= 15) {
					state.updatePhase = "failed";
					state.updateError = error && error.message ? error.message : String(error);
					showToast(t("update.failed.title", { error: state.updateError }));
					renderUpdate();
					return;
				}
				startUpdatePoll();
			}
		}, 2000);
	}

	// A panel started as a login item can stay open for weeks. The server only
	// contacts the registry once its own cache is stale (24 h after a success,
	// 1 h after a failure), so asking again costs one local request; the hooks
	// guard keeps the interval out of environments without timers.
	const UPDATE_RECHECK_MS = 6 * 3600e3;

	function maybeAutoCheckUpdates() {
		if (!NATIVE) return;
		const app = state.settings && state.settings.app ? state.settings.app : null;
		if (!app || !app.installed) return;
		void checkForAppUpdate(false);
		if (state.updateRecheckTimer !== null || typeof setInterval !== "function") return;
		state.updateRecheckTimer = setInterval(() => {
			if (document.hidden) return;
			if (state.updatePhase !== "idle" && state.updatePhase !== "available") return;
			void checkForAppUpdate(false, { quiet: true });
		}, UPDATE_RECHECK_MS);
	}
