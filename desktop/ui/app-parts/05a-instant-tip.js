	// ── instant, click-pinnable tooltips ──────────────────────────────
	//
	// The native `title` attribute waits around a second before it appears and
	// cannot be pinned, which made the window/balance details feel unresponsive.
	// Every metric trigger opens its own popover immediately on hover or focus;
	// clicking (or Enter/Space) pins it so it can be read without holding the
	// pointer, and Escape or an outside click closes it. The popover is
	// fixed-position and clamped to the viewport, so the panel's scroll
	// container cannot clip it. When the document has no body (the offline
	// tests) the native title is kept as the fallback.
	let tipNode = null;
	let tipTrigger = null;
	let tipPinned = false;
	let tipListenersBound = false;

	function customTipsAvailable() {
		return typeof document !== "undefined"
			&& document.body !== null
			&& typeof document.body === "object"
			&& typeof document.body.appendChild === "function";
	}

	/** The text attached to a trigger; a function is evaluated when shown. */
	function tipTextFor(node) {
		const value = node && typeof node.getAttribute === "function" ? node.getAttribute("data-tip") : null;
		if (typeof value === "string" && value !== "") return value;
		const property = node && typeof node.tip === "string" ? node.tip : "";
		return property;
	}

	function ensureTipNode() {
		if (tipNode !== null && tipNode.parentNode !== null) return tipNode;
		if (!customTipsAvailable()) return null;
		tipNode = document.createElement("div");
		tipNode.id = "instant-tip";
		tipNode.className = "instant-tip";
		tipNode.setAttribute("role", "tooltip");
		document.body.appendChild(tipNode);
		return tipNode;
	}

	function placeTip(trigger) {
		const node = ensureTipNode();
		if (node === null || !trigger || typeof trigger.getBoundingClientRect !== "function") return;
		const rect = trigger.getBoundingClientRect();
		const viewportWidth = typeof window.innerWidth === "number" ? window.innerWidth : 1024;
		const viewportHeight = typeof window.innerHeight === "number" ? window.innerHeight : 768;
		const maxWidth = Math.max(0, Math.min(300, viewportWidth - 16));
		node.style.maxWidth = maxWidth + "px";
		node.style.visibility = "hidden";
		node.style.display = "block";
		const width = node.offsetWidth > 0 ? node.offsetWidth : Math.min(maxWidth, 240);
		const height = node.offsetHeight > 0 ? node.offsetHeight : 64;
		let left = rect.left;
		if (left + width > viewportWidth - 8) left = viewportWidth - width - 8;
		left = Math.max(8, left);
		let top = rect.top - height - 8;
		if (top < 8) top = rect.bottom + 8;
		if (top + height > viewportHeight - 8) top = Math.max(8, viewportHeight - height - 8);
		node.style.left = Math.round(left) + "px";
		node.style.top = Math.round(top) + "px";
		node.style.visibility = "visible";
	}

	function showTip(trigger, pinned = false) {
		const text = tipTextFor(trigger);
		if (text === "") return;
		const node = ensureTipNode();
		if (node === null) return;
		node.textContent = text;
		// Screen readers follow aria-describedby; the visible tip alone is
		// unreachable to them.
		if (tipTrigger !== null && tipTrigger !== trigger && typeof tipTrigger.removeAttribute === "function") {
			tipTrigger.setAttribute("aria-expanded", "false");
			tipTrigger.removeAttribute("aria-describedby");
		}
		tipPinned = pinned;
		tipTrigger = trigger;
		if (trigger && typeof trigger.setAttribute === "function") {
			trigger.setAttribute("aria-expanded", "true");
			trigger.setAttribute("aria-describedby", "instant-tip");
		}
		placeTip(trigger);
	}

	function hideTip() {
		if (tipNode !== null) {
			tipNode.style.display = "none";
			tipNode.textContent = "";
		}
		if (tipTrigger && typeof tipTrigger.setAttribute === "function") {
			tipTrigger.setAttribute("aria-expanded", "false");
			if (typeof tipTrigger.removeAttribute === "function") tipTrigger.removeAttribute("aria-describedby");
		}
		tipTrigger = null;
		tipPinned = false;
	}

	function bindTipListeners() {
		if (tipListenersBound || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
		tipListenersBound = true;
		document.addEventListener("mousedown", (event) => {
			const target = event && event.target;
			if (tipTrigger && target && typeof tipTrigger.contains === "function" && tipTrigger.contains(target)) return;
			// A pinned popover is closed by any click that is not its trigger.
			if (tipPinned) hideTip();
		});
		document.addEventListener("keydown", (event) => {
			if (event && event.key === "Escape") hideTip();
		});
		window.addEventListener("resize", () => {
			if (tipTrigger !== null && tipNode !== null && tipNode.style.display !== "none") placeTip(tipTrigger);
		});
		window.addEventListener("scroll", () => {
			if (tipTrigger !== null && tipNode !== null && tipNode.style.display !== "none") placeTip(tipTrigger);
		}, true);
	}

	/**
	 * Attach an instant tooltip to a node. `text` may be a string or a function
	 * that resolves the current text (peak hours change while the panel stays
	 * open). The text is mirrored to `data-tip` so updates only need to change
	 * one attribute; tests without a body still get the native title.
	 */
	function attachTip(node, text) {
		if (!node) return node;
		const resolve = typeof text === "function" ? text : () => String(text === undefined || text === null ? "" : text);
		const initial = resolve();
		node.setAttribute("data-tip", initial);
		node.setAttribute("role", "button");
		node.setAttribute("tabindex", "0");
		node.classList.add("has-tip");
		if (!customTipsAvailable()) node.title = initial;
		bindTipListeners();
		node.addEventListener("mouseenter", () => {
			if (!tipPinned) showTip(node);
		});
		node.addEventListener("mouseleave", () => {
			if (!tipPinned && tipTrigger === node) hideTip();
		});
		node.addEventListener("focus", () => {
			if (!tipPinned) showTip(node);
		});
		node.addEventListener("blur", () => {
			if (!tipPinned && tipTrigger === node) hideTip();
		});
		node.addEventListener("click", (event) => {
			if (event && typeof event.stopPropagation === "function") event.stopPropagation();
			if (event && typeof event.preventDefault === "function") event.preventDefault();
			if (tipPinned && tipTrigger === node) hideTip();
			else showTip(node, true);
		});
		node.addEventListener("keydown", (event) => {
			if (!event) return;
			if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
				if (typeof event.preventDefault === "function") event.preventDefault();
				if (tipPinned && tipTrigger === node) hideTip();
				else showTip(node, true);
			} else if (event.key === "Escape") {
				hideTip();
			}
		});
		return node;
	}

	/** Update a trigger's tooltip text (peak hours, live balance). */
	function setTipText(node, text) {
		if (!node) return;
		const value = String(text === undefined || text === null ? "" : text);
		node.setAttribute("data-tip", value);
		if (!customTipsAvailable()) node.title = value;
		if (tipTrigger === node && tipNode !== null && tipNode.style.display !== "none") {
			if (!value) return hideTip();
			tipNode.textContent = value;
			placeTip(node);
		}
	}
