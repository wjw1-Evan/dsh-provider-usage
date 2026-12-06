	/**
	 * Animate a balance from the previous poll's value to the refreshed one, so
	 * a change is visible instead of silently replacing the number.
	 */
	function animateBalanceText(node, from, to, currency) {
		const start = numberOf(from);
		const target = numberOf(to);
		if (start === null || target === null || start === target) {
			node.textContent = formatMoney(target, currency);
			return;
		}
		if (typeof window.requestAnimationFrame !== "function") {
			node.textContent = formatMoney(target, currency);
			return;
		}
		const started = typeof window.performance === "object" && window.performance !== null
			&& typeof window.performance.now === "function" ? window.performance.now() : Date.now();
		const duration = 650;
		const step = (now) => {
			const progress = Math.min(1, Math.max(0, (now - started) / duration));
			const eased = 1 - Math.pow(1 - progress, 3);
			node.textContent = formatMoney(start + (target - start) * eased, currency);
			if (progress < 1) window.requestAnimationFrame(step);
			else node.textContent = formatMoney(target, currency);
		};
		node.textContent = formatMoney(start, currency);
		window.requestAnimationFrame(step);
	}

	/**
	 * Header balance badge. A valid balance is a toned pill (green / amber at
	 * 5 / red at 1) whose tooltip names the source and composition; a changed
	 * balance counts from the old value and floats a signed delta chip. A
	 * missing console login becomes an actionable "Set up" chip, and a wire
	 * failure stays a muted dash instead of an error card.
	 */
	function createProviderSide(provider, deltas) {
		if (state.config && state.config.showBalances === false) return null;
		const balance = provider.balance && numberOf(provider.balance.amount) !== null ? provider.balance : null;
		const meta = provider.meta && typeof provider.meta === "object" ? provider.meta : {};
		const delta = deltas && deltas[provider.id] ? deltas[provider.id] : null;
		const side = el("div", "provider-side");
		if (balance !== null) {
			const tone = balanceTone(balance);
			const details = balance.details && typeof balance.details === "object" ? balance.details : null;
			// A low balance the console says can be topped up becomes a direct
			// console link, exactly like the DSH widget; a healthy number is not.
			const canRecharge = tone !== "" && details !== null
				&& (details.canPurchaseCredits === true || details.canEnableAutoRecharge === true);
			const badge = el(canRecharge ? "a" : "span", "provider-balance" + (tone === "" ? "" : " " + tone) + (canRecharge ? " is-recharge" : ""));
			if (canRecharge) {
				badge.href = OPENCODE_CONSOLE_URL;
				badge.target = "_blank";
				badge.rel = "noreferrer";
				badge.title = t("balance.recharge.title");
			} else {
				attachTip(badge, () => balanceTitleOf(provider, balance, delta));
			}
			if (delta !== null) animateBalanceText(badge, delta.from, balance.amount, balance.currency);
			else badge.textContent = balanceTextOf(balance);
			side.appendChild(badge);
			if (delta !== null) {
				const chip = el("span", "balance-delta " + (delta.amount < 0 ? "is-down" : "is-up"), formatDeltaShort(delta));
				attachTip(chip, t("balance.delta.title", {
					from: formatMoney(delta.from, delta.currency),
					to: formatMoney(delta.to, delta.currency)
				}));
				side.appendChild(chip);
			}
			return side;
		}
		if (typeof meta.balanceSetup === "string" && meta.balanceSetup !== "") {
			const setup = el("span", "provider-balance is-setup", t("balance.setup"));
			const reason = typeof meta.balanceError === "string" && meta.balanceError !== ""
				? t("balance.setup.title") + " · " + meta.balanceError
				: t("balance.setup.title");
			attachTip(setup, reason);
			setup.addEventListener("click", () => {
				hideTip();
				openSettings();
			});
			setup.addEventListener("keydown", (event) => {
				if (event && (event.key === "Enter" || event.key === " " || event.key === "Spacebar")) {
					hideTip();
					openSettings();
				}
			});
			side.appendChild(setup);
			return side;
		}
		if (meta.balanceMissing === true) {
			side.appendChild(attachTip(el("span", "provider-balance is-muted", t("balance.missing")), t("balance.missing.title")));
			return side;
		}
		if (typeof meta.balanceError === "string" && meta.balanceError !== "") {
			side.appendChild(attachTip(
				el("span", "provider-balance is-muted", t("balance.none")),
				t("balance.none.title", { error: meta.balanceError })
			));
			return side;
		}
		return null;
	}

	/** The monthly token count, when a provider reports it. */
	function monthlyTokenWindow(provider) {
		const windows = Array.isArray(provider && provider.windows) ? provider.windows : [];
		return windows.find((window) => window && window.key === "monthly" && numberOf(window.tokensUsed) !== null)
			?? windows.find((window) => window && numberOf(window.tokensUsed) !== null)
			?? null;
	}

	/**
	 * Bottom token summary, shared by all three providers. GLM's seven-day total
	 * wins when present; otherwise OpenCode GO / Command Code use the monthly
	 * window's `tokensUsed`. The line matches GLM's existing bottom summary and
	 * carries the same detailed tooltip as the old in-row metric.
	 */
	function renderTokenStats(provider) {
		const glmText = glmStatsTokenText(provider.meta);
		if (glmText !== "") {
			const line = el("p", "provider-token-stats", t("widget.tokens.metric", { v: glmText }));
			return attachTip(line, () => glmStatsTip(provider.meta));
		}
		const window = monthlyTokenWindow(provider);
		if (window === null) return null;
		const text = formatCompact(window.tokensUsed);
		if (text === "") return null;
		const line = el("p", "provider-token-stats", t("widget.tokens.metric", { v: text }));
		return attachTip(line, () => monthlyTokensTitle(window, provider.meta, text));
	}

	/** First child whose class starts with `prefix` (works for HTMLCollection). */
	function firstChildByClass(node, prefix) {
		if (!node || !node.children) return null;
		const children = Array.prototype.slice.call(node.children);
		for (const child of children) {
			if (child && typeof child.className === "string" && child.className.indexOf(prefix) === 0) return child;
		}
		return null;
	}

	/** Refresh one peak footer's chip and tooltip without re-rendering the card. */
	function updatePeakLine(line, providerId) {
		const chip = firstChildByClass(line, "provider-peak-chip");
		if (chip) {
			chip.textContent = peakChipText(providerId);
			chip.classList.toggle("is-peak", peakIsNow(providerId));
		}
		setTipText(line, peakTitle(providerId));
	}

	function updatePeakHints() {
		if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
		const lines = document.querySelectorAll("[data-peak]");
		for (const line of lines) {
			const id = line && typeof line.getAttribute === "function" ? line.getAttribute("data-peak") : "";
			if (id && PEAK_HINTS[id]) updatePeakLine(line, id);
		}
	}

	/** A live peak / off-peak chip plus the vendor's schedule. */
	function renderPeak(provider) {
		const spec = PEAK_HINTS[provider.id];
		if (!spec) return null;
		const line = el("div", "provider-peak");
		line.setAttribute("data-peak", provider.id);
		const chip = el("span", "provider-peak-chip", "");
		const windowText = el("span", "provider-peak-window", t(spec.windowKey));
		line.appendChild(chip);
		line.appendChild(windowText);
		attachTip(line, () => peakTitle(provider.id));
		updatePeakLine(line, provider.id);
		return line;
	}

	function createErrorBlock(provider) {
		const block = el("div", "provider-error");
		const message = provider.code === "no-subscription"
			? t("error.no-subscription")
			: (provider.error || t("provider.error"));
		block.appendChild(el("p", null, message));
		const retry = el("button", "retry-button", t("provider.retry"));
		retry.type = "button";
		retry.addEventListener("click", () => {
			refreshUsage({ force: true, manual: true });
		});
		block.appendChild(retry);
		return block;
	}

	// Available GLM reset cards live under meta.resetCards, read best-effort by
	// the provider. They are not quota windows, so they render as their own
	// compact line: a visible summary plus one tooltip line per card. Expiry
	// times arrive as Beijing time without a zone marker, so the tooltip labels
	// them UTC+8 instead of letting the browser guess the local zone.
	function renderResetCards(provider) {
		const meta = provider && typeof provider.meta === "object" && provider.meta !== null ? provider.meta : null;
		const cards = meta && typeof meta.resetCards === "object" && meta.resetCards !== null ? meta.resetCards : null;
		if (!cards) return null;
		const read = (list) => (Array.isArray(list) ? list : []).filter((card) => {
			return card && typeof card === "object" && typeof card.expireTime === "string" && card.expireTime.length >= 10;
		});
		const groups = [
			{ type: t("glm.reset.fiveHour"), cards: read(cards.fiveHour) },
			{ type: t("glm.reset.week"), cards: read(cards.week) }
		];
		let total = 0;
		let earliest = "";
		for (const group of groups) {
			total += group.cards.length;
			for (const card of group.cards) {
				if (!earliest || card.expireTime < earliest) earliest = card.expireTime;
			}
		}
		if (!total) return null;
		const parts = [];
		for (const group of groups) {
			if (group.cards.length) parts.push(t("glm.reset.count", { type: group.type, count: group.cards.length }));
		}
		parts.push(t("glm.reset.expires", { date: earliest.slice(0, 10) }));
		const line = el("p", "provider-resets", t("glm.reset.label") + " " + parts.join(" · "));
		const tip = [t("glm.reset.title")];
		for (const group of groups) {
			for (const card of group.cards) {
				const grantType = typeof card.grantType === "string" ? card.grantType.trim() : "";
				tip.push(grantType
					? t("glm.reset.card", { type: group.type, grantType: grantType, expireTime: card.expireTime })
					: t("glm.reset.cardPlain", { type: group.type, expireTime: card.expireTime }));
			}
		}
		tip.push(t("glm.reset.note"));
		return attachTip(line, tip.join("\n"));
	}

