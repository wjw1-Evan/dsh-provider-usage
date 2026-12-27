	/**
	 * Natural height of the panel content, independent of the current window
	 * height. In manual-size mode the panel is pinned to 100vh and the provider
	 * list scrolls, so measure with the panel height auto and the list at its
	 * content height, then restore every inline style before paint.
	 */
	function measureContentHeight() {
		const manual = document.documentElement.classList.contains("manual-size");
		const panelHeight = PANEL.style.height;
		const panelMaxHeight = PANEL.style.maxHeight;
		const providersFlex = PROVIDERS_EL.style.flex;
		const providersMinHeight = PROVIDERS_EL.style.minHeight;
		const providersOverflow = PROVIDERS_EL.style.overflowY;
		const scrollTop = PROVIDERS_EL.scrollTop;
		if (manual) {
			PANEL.style.height = "auto";
			PANEL.style.maxHeight = "none";
			PROVIDERS_EL.style.flex = "0 0 auto";
			PROVIDERS_EL.style.minHeight = "auto";
			PROVIDERS_EL.style.overflowY = "visible";
		} else {
			PANEL.style.maxHeight = "none";
		}
		const height = Math.ceil(PANEL.getBoundingClientRect().height);
		PANEL.style.height = panelHeight;
		PANEL.style.maxHeight = panelMaxHeight;
		PROVIDERS_EL.style.flex = providersFlex;
		PROVIDERS_EL.style.minHeight = providersMinHeight;
		PROVIDERS_EL.style.overflowY = providersOverflow;
		if (manual) PROVIDERS_EL.scrollTop = scrollTop;
		return height;
	}

	function nativePostHeight() {
		if (!NATIVE) return;
		// Measure synchronously instead of waiting for requestAnimationFrame.
		// The panel can load while its window is still hidden (login, locked
		// screen, another Space); WebKit throttles rAF there, and a dropped
		// frame would leave the native window stuck at its initial height.
		const height = measureContentHeight();
		if (!height) return;
		if (document.documentElement.classList.contains("manual-size")) {
			// A fixed-size window still needs the content height so the native
			// drag can stop at the fully visible content instead of the screen
			// edge. This does not resize the window.
			if (Math.abs(height - lastContentHeight) < 1) return;
			lastContentHeight = height;
			nativePost({ type: "content-height", height: height });
			return;
		}
		if (Math.abs(height - lastHeight) < 1) return;
		lastHeight = height;
		lastContentHeight = height;
		nativePost({ type: "resize", height: height });
	}

	function setDot(className) {
		STATUS_DOT.className = "status-dot" + (className ? " " + className : "");
	}

	function needsCredential(row) {
		return row.status === "error" && row.code === "no-credential" && !row.lastGoodAt && !row.balance
			&& !["read-failed", "invalid-response", "service-unavailable"].includes(row.fallback?.reason);
	}

	function summarize() {
		const usage = state.usage;
		const enabled = usage && Array.isArray(usage.enabled) ? usage.enabled : [];
		const all = usage && Array.isArray(usage.providers) ? usage.providers : [];
		const providers = state.showUnconfigured ? all : all.filter(row => !needsCredential(row));
		const failed = providers.filter((provider) => provider.status === "error").length;
		// provider.fallback marks a source fallback (usage service -> built-in
		// HTTP), not old data: a healthy read can carry it, so only servedStale
		// may light the cached state.
		const stale = Boolean(usage && usage.servedStale) || providers.some((provider) => provider.servedStale);
		return { missing: all.length - providers.length, enabled: enabled, providers: providers, failed: failed, stale: stale };
	}

