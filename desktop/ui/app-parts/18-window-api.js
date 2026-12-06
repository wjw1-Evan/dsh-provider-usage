	window.dshRefresh = (force) => refreshUsage({ force: force !== false, manual: true });
	window.dshOpenSettings = () => { openSettings(); };
	window.dshCheckForUpdates = (force) => {
		void checkForAppUpdate(force !== false, { manual: true });
	};
	window.dshSetManualSize = (enabled) => {
		const manual = Boolean(enabled);
		document.documentElement.classList.toggle("manual-size", manual);
		if (!manual) {
			// The page may be returning to the same content height it had before
			// the manual resize; force a fresh measurement and native post.
			lastHeight = 0;
			nativePostHeight();
		}
	};

	boot().catch((error) => {
		renderErrorState(error);
		renderStatus();
	});
})();
