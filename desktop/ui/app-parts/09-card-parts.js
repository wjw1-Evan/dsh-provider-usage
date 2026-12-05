	function createBalanceRow(balance) {
		if (!balance || numberOf(balance.amount) === null) return null;
		const row = el("div", "balance-row");
		const key = balance.labelKey || "balance.generic";
		const label = t(key);
		row.appendChild(el("span", "balance-label", label === key ? t("balance.generic") : label));
		row.appendChild(el("span", "balance-value", formatMoney(balance.amount, balance.currency)));
		return row;
	}

	function createErrorBlock(provider) {
		const block = el("div", "provider-error");
		block.appendChild(el("p", null, provider.error || t("provider.error")));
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
		line.title = tip.join("\n");
		return line;
	}

