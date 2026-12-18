		// ── cordis plugin entry ──
		const inject = ["slots", "locale"];

		function apply(ctx) {
			pluginContext = ctx;
			ctx.effect(() => () => {
				if (pluginContext === ctx) pluginContext = null;
			}, "dsh-multi-provider-usage: context");
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-multi-provider-usage: dictionaries");
			const registerWidget = () => ctx.slots.register({
				name: "sidebar.footer.action",
				id: PACKAGE_NAME,
				order: 0,
				label: "Provider usage",
				locale: NS
			}, WidgetBoundary);
			const registerConfig = () => ctx.slots.register({
				name: "plugins.bundle.config",
				key: CONFIG_KEY,
				locale: NS
			}, BundleConfig);
			// The settings page is additive: a host that predates the Plugins
			// panel (or a slots service without `inject`) must lose only this
			// page, never the widget.
			//
			// The disposer returned by `register()` must travel back to the
			// caller: `slots.inject` runs the callback inside `ctx.effect`, and
			// an unreturned disposer means the keyed entry is never released —
			// a later re-registration then throws "already has an entry for key".
			const registerConfigSafely = () => {
				try {
					return registerConfig();
				} catch (_error) {
					// no plugins.bundle.config slot in this composition
					return undefined;
				}
			};
			if (typeof ctx.slots.inject === "function") {
				ctx.slots.inject("sidebar.footer.action", registerWidget);
				try {
					ctx.slots.inject("plugins.bundle.config", registerConfigSafely);
				} catch (_error) {
					// older slots service: the widget alone still works
				}
			} else {
				ctx.effect(registerWidget, "dsh-multi-provider-usage: widget registration");
				ctx.effect(registerConfigSafely, "dsh-multi-provider-usage: settings page registration");
			}
		}

		exports.apply = apply;
		exports.inject = inject;
		exports.CONFIG_KEY = CONFIG_KEY;
		exports.SUMMARY = SUMMARY;
		exports.Widget = Widget;
		exports.WidgetBoundary = WidgetBoundary;
		exports.BundleConfig = BundleConfig;
		exports.SettingsPage = SettingsPage;
		exports.UsageSection = UsageSection;
		exports.InviteLink = InviteLink;
		exports.CopyButton = CopyButton;
		exports.ConsoleGuide = ConsoleGuide;
		exports.GLM_INVITE_URL = GLM_INVITE_URL;
		exports.balanceDeltasBetween = balanceDeltasBetween;
		exports.formatSignedMoney = formatSignedMoney;
		exports.formatDeltaShort = formatDeltaShort;
		exports.MetricTip = MetricTip;
		exports.glmPeakInfo = glmPeakInfo;
		exports.commandCodePeakInfo = commandCodePeakInfo;
		exports.opencodeGoPeakInfo = opencodeGoPeakInfo;
		exports.dshUpdateApi = dshUpdateApi;
		exports.requestDshUpdate = requestDshUpdate;
		exports.updateBadge = updateBadge;
		exports.localUpdateBadge = localUpdateBadge;
		exports.openPluginUpdateTarget = openPluginUpdateTarget;
		exports.readAppliedUpdateVersion = readAppliedUpdateVersion;
exports.readAppliedUpdate = readAppliedUpdate;
exports.readSkippedUpdateVersion = readSkippedUpdateVersion;
exports.skipUpdateVersion = skipUpdateVersion;
exports.unskipUpdateVersion = unskipUpdateVersion;
exports.releaseNotesUrl = releaseNotesUrl;
exports.RELEASES_URL = RELEASES_URL;
exports.UpdateRow = UpdateRow;
exports.credentialRefError = credentialRefError;
exports.staleBadgeTitle = staleBadgeTitle;
exports.AnimatedBalance = AnimatedBalance;
exports.prefersReducedMotion = prefersReducedMotion;
		exports.markUpdateApplied = markUpdateApplied;
		exports.windowLabel = windowLabel;
		exports.formFromValue = formFromValue;
		exports.formatMoney = formatMoney;
		return module.exports;
	}
});
