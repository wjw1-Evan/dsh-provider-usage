	function nativePostHeight() {
		if (!NATIVE) return;
		// Once the user has dragged the grip, the window keeps the size they
		// chose; content scrolls inside it instead of resizing the window.
		if (document.documentElement.classList.contains("manual-size")) return;
		// Measure synchronously instead of waiting for requestAnimationFrame.
		// The panel can load while its window is still hidden (login, locked
		// screen, another Space); WebKit throttles rAF there, and a dropped
		// frame would leave the native window stuck at its initial height.
		// The panel is capped at 100vh while it lives in the current window, so
		// lift that cap for one measurement and let real content grow the window.
		PANEL.style.maxHeight = "none";
		const height = Math.ceil(PANEL.getBoundingClientRect().height);
		PANEL.style.maxHeight = "";
		if (!height || Math.abs(height - lastHeight) < 1) return;
		lastHeight = height;
		nativePost({ type: "resize", height: height });
	}

	function setDot(className) {
		STATUS_DOT.className = "status-dot" + (className ? " " + className : "");
	}

	function summarize() {
		const usage = state.usage;
		const enabled = usage && Array.isArray(usage.enabled) ? usage.enabled : [];
		const providers = usage && Array.isArray(usage.providers) ? usage.providers : [];
		const failed = providers.filter((provider) => provider.status === "error").length;
		// provider.fallback marks a source fallback (usage service -> built-in
		// HTTP), not old data: a healthy read can carry it, so only servedStale
		// may light the cached state.
		const stale = Boolean(usage && usage.servedStale) || providers.some((provider) => provider.servedStale);
		return { enabled: enabled, providers: providers, failed: failed, stale: stale };
	}

