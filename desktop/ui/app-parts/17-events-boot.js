	function hidePanel() {
		if (NATIVE) {
			nativePost({ type: "hide" });
		} else {
			showToast(t("toast.hideUnavailable"));
		}
	}

	function bindEvents() {
		REFRESH_BUTTON.addEventListener("click", () => {
			refreshUsage({ force: true, manual: true });
		});
		SETTINGS_BUTTON.addEventListener("click", openSettings);
		HIDE_BUTTON.addEventListener("click", hidePanel);
		SETTINGS_CLOSE.addEventListener("click", closeSettings);
		SETTINGS_CANCEL.addEventListener("click", closeSettings);
		SETTINGS_FORM.addEventListener("submit", saveSettings);
		SETTINGS_EL.addEventListener("click", (event) => {
			if (event.target === SETTINGS_EL) closeSettings();
		});
		LAUNCH_TOGGLE.addEventListener("change", onLaunchToggle);
		if (UPDATE_BADGE) UPDATE_BADGE.addEventListener("click", onUpdateBadgeClick);
		if (UPDATE_CHECK) UPDATE_CHECK.addEventListener("click", () => {
			void checkForAppUpdate(true, { manual: true });
		});
		PROVIDER_OPENCODE.addEventListener("change", updateProviderNotes);
		PROVIDER_COMMAND.addEventListener("change", updateProviderNotes);
		PROVIDER_GLM.addEventListener("change", updateProviderNotes);
		AUTO_REDEEM_TOGGLE.addEventListener("change", syncAutoRedeemControls);

		PROVIDERS_EL.addEventListener("click", (event) => {
			const target = event.target;
			if (target && target.classList && target.classList.contains("retry-button")) {
				refreshUsage({ force: true, manual: true });
			}
		});

		document.addEventListener("keydown", (event) => {
			if (event.key === "Escape" && !SETTINGS_EL.hidden) {
				closeSettings();
			}
		});

		document.addEventListener("visibilitychange", () => {
			if (document.hidden) {
				if (state.timer) clearTimeout(state.timer);
				state.timer = null;
				return;
			}
			const age = state.lastFetch ? Date.now() - state.lastFetch : Infinity;
			if (age >= refreshInterval()) refreshUsage({ force: false });
			else scheduleNext();
		});

		window.addEventListener("focus", () => {
			if (document.hidden) return;
			const age = state.lastFetch ? Date.now() - state.lastFetch : Infinity;
			if (age >= Math.max(15000, refreshInterval() / 2)) refreshUsage({ force: false });
		});

		window.addEventListener("online", () => {
			refreshUsage({ force: true });
		});

		window.addEventListener("resize", nativePostHeight);
	}

	async function boot() {
		setLanguage(resolveLang(null));
		document.documentElement.classList.add(NATIVE ? "native" : "browser");
		addPanelModeNote();
		buildSelects();
		bindEvents();
		applyStaticStrings();
		startPeakTicker();
		STATUS_LINE.textContent = t("status.loading");
		setDot("is-load");

		await loadSettings();
		await refreshUsage({ force: true });
		maybeAutoCheckUpdates();

		if (document.fonts && document.fonts.ready) {
			document.fonts.ready.then(nativePostHeight).catch(() => {});
		}
		nativePostHeight();
	}

