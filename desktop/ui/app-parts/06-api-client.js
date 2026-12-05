	/**
	 * The desktop shell injects the per-launch API token out of band (a
	 * WKUserScript, never through the HTML or any JSON response). Read it lazily
	 * so a value that is not a plain string is simply treated as "no token".
	 * @returns {string}
	 */
	function desktopToken() {
		const value = window.__DSH_DESKTOP_TOKEN__;
		const token = typeof value === "string" ? value.trim() : "";
		// Anything that could fold a header is treated as no token at all; the
		// request still goes out and the server answers 401.
		return token && !/[\x00-\x1f\x7f]/.test(token) ? token : "";
	}

	/** True for the relative API paths this client uses ("/api/…"). */
	function isApiPath(path) {
		return typeof path === "string" && path.startsWith("/api/");
	}

	async function api(path, options) {
		const init = Object.assign({ cache: "no-store" }, options || {});
		const headers = Object.assign({}, init.headers || {});
		const token = desktopToken();
		if (token && isApiPath(path)) headers["Authorization"] = "Bearer " + token;
		if (init.method === "POST") headers["X-DSH-Desktop"] = "1";
		if (init.body && typeof init.body !== "string") {
			headers["Content-Type"] = "application/json";
			init.body = JSON.stringify(init.body);
		}
		init.headers = headers;
		const response = await fetch(path, init);
		let payload = null;
		try {
			payload = await response.json();
		} catch (error) {
			payload = null;
		}
		if (!response.ok) {
			let message = payload && (payload.message || payload.error) ? (payload.message || payload.error) : "HTTP " + response.status;
			// A rejected token is not a transient server error: say so in the
			// user's language instead of echoing the raw payload.
			if (response.status === 401) message = t("status.unauthorized");
			const failure = new Error(message);
			failure.status = response.status;
			failure.payload = payload;
			throw failure;
		}
		return payload;
	}

