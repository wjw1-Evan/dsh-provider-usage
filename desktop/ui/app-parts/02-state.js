	let lang = "en";
	let locale = "en-US";
	let lastHeight = 0;
	let lastContentHeight = 0;

	const state = {
		config: null,
		settings: null,
		usage: null,
		fetchError: null,
		refreshing: false,
		inflight: null,
		inflightForce: false,
		rerun: null,
		unauthorized: false,
		lastFetch: 0,
		timer: null,
		toastTimer: null,
		peakTimer: null,
		saving: false,
		launchBusy: false,
		// Remembered provider collapse state and the previous balance snapshot
		// used to animate a changed balance and float its delta chip.
		collapsed: null,
		showUnconfigured: false,
		balances: {},
		pendingDeltas: {},
		// The last automatic reset-card use a poll has shown, and the page clock
		// when that poll ran. Undefined until the first snapshot, which is the
		// baseline rather than news; a use older than the previous snapshot is
		// history as well.
		autoRedeemSeen: undefined,
		autoRedeemSeenAt: undefined,
		update: null,
		updatePhase: "idle",
		updateError: null,
		updatePollTimer: null,
		// The long-lived panel's periodic update check (see maybeAutoCheckUpdates).
		updateRecheckTimer: null
	};

