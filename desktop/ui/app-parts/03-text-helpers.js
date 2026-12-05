	function t(key, vars) {
		const table = STRINGS[lang] || STRINGS.en;
		let value = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : STRINGS.en[key];
		if (value === undefined || value === null) value = key;
		if (vars) {
			value = String(value).replace(/\{(\w+)\}/g, (match, name) => {
				return vars[name] === undefined || vars[name] === null ? match : String(vars[name]);
			});
		}
		return value;
	}

	function el(tag, className, text) {
		const node = document.createElement(tag);
		if (className) node.className = className;
		if (text !== undefined && text !== null) node.textContent = text;
		return node;
	}

	function nativePost(message) {
		if (!NATIVE) return;
		try {
			window.webkit.messageHandlers.dshDesktop.postMessage(message);
		} catch (error) {
			/* The shell may be tearing the page down. */
		}
	}

	function resolveLang(preference) {
		if (preference === "zh" || preference === "en") return preference;
		const languages = Array.isArray(navigator.languages) && navigator.languages.length ? navigator.languages : [navigator.language || ""];
		for (const value of languages) {
			if (String(value).toLowerCase().indexOf("zh") === 0) return "zh";
		}
		return "en";
	}

