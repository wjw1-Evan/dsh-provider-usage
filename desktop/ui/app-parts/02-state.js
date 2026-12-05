	let lang = "en";
	let locale = "en-US";
	let lastHeight = 0;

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
		saving: false,
		launchBusy: false
	};

