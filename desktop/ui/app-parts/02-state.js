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
		balances: {},
		pendingDeltas: {},
		update: null,
		updatePhase: "idle",
		updateError: null,
		updateConfirmTimer: null,
		updatePollTimer: null
	};

