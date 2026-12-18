		function Field(props) {
			return react_jsx_runtime.jsx("label", {
				style: PS.field,
				children: [
					react_jsx_runtime.jsx("span", { style: PS.fieldLabel, children: props.label }),
					props.children
				]
			});
		}

		function StatusLine(props) {
			return react_jsx_runtime.jsx("div", {
				style: props.error ? PS.err : PS.status,
				children: props.children
			});
		}

		/**
		 * Copy a short text, preferring the async clipboard and falling back to
		 * a hidden selection for shells that only ship `execCommand`. Returns a
		 * boolean so the caller can show a failure hint instead of a lie.
		 */
		async function copyText(text) {
			try {
				if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
					await navigator.clipboard.writeText(text);
					return true;
				}
			} catch (_error) {
				// fall through to the selection fallback
			}
			try {
				const area = document.createElement("textarea");
				area.value = text;
				area.setAttribute("readonly", "");
				area.style.position = "fixed";
				area.style.top = "-1000px";
				area.style.opacity = "0";
				document.body.appendChild(area);
				try {
					area.select();
					const ok = document.execCommand("copy");
					return ok === true;
				} finally {
					// execCommand may throw (unsupported, permission); the hidden
					// textarea must not accumulate in <body> either way.
					document.body.removeChild(area);
				}
			} catch (_error) {
				return false;
			}
		}

		/**
		 * A small copy button with the transient "Copied / Copy failed" note.
		 * Shared by the referral row and the balance setup guide. `value` is
		 * what lands on the clipboard; `label`/`copiedKey`/`failedKey` let the
		 * caller pick the wording. Returns a boolean path so the caller can
		 * show a failure hint instead of a lie.
		 */
		function CopyButton(props) {
			const t = props.t;
			const [status, setStatus] = react.useState("idle");
			const timer = react.useRef(null);
			react.useEffect(() => () => {
				if (timer.current !== null) clearTimeout(timer.current);
			}, []);
			const copy = async () => {
				const ok = await copyText(props.value);
				setStatus(ok ? "copied" : "failed");
				if (timer.current !== null) clearTimeout(timer.current);
				timer.current = setTimeout(() => setStatus("idle"), 1800);
			};
			const note = status === "copied"
				? t(props.copiedKey ?? "cfg.invite.copied")
				: status === "failed" ? t(props.failedKey ?? "cfg.invite.copyFailed") : "";
			return react_jsx_runtime.jsx("div", {
				style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
				children: [
					react_jsx_runtime.jsx("button", {
						type: "button",
						className: "dpu-cfg-button",
						style: { ...PS.button, ...PS.buttonSmall },
						onClick: copy,
						children: props.label ?? t("cfg.invite.copy")
					}, "copy"),
					// Announced when it appears: a screen-reader user hears "Copied"
					// instead of a silent colour change.
					note === "" ? null : react_jsx_runtime.jsx("span", {
						role: "status",
						style: status === "failed" ? PS.warn : PS.ok,
						children: note
					}, "copy-note")
				]
			});
		}

		/**
		 * The GLM card's referral row: the invitation URL and a Copy button.
		 * Purely local — no host route reads it and it is never part of the
		 * saved settings value, so saving settings cannot rewrite it.
		 */
		function InviteLink(props) {
			const t = props.t;
			return react_jsx_runtime.jsx("div", {
				style: PS.inviteRow,
				children: [
					react_jsx_runtime.jsx("span", { style: PS.fieldLabel, children: t("cfg.invite") }),
					react_jsx_runtime.jsx("a", {
						style: PS.inviteLink,
						href: props.url,
						target: "_blank",
						rel: "noreferrer",
						children: props.url
					}),
					react_jsx_runtime.jsx(CopyButton, { t: t, value: props.url }, "invite-copy")
				]
			});
		}

		/**
		 * The balance setup guide on the OpenCode GO card, shown whenever the
		 * console read is not configured or names a fixable reason (API-key
		 * login, expired sign-in). Two steps, each with an actionable row:
		 * the CLI sign-in command (copyable), and a re-check that re-reads
		 * the sign-in state and refreshes the balance without restarting DSH.
		 * The lead-in names the state-specific fix.
		 */
		function ConsoleGuide(props) {
			const t = props.t;
			const [checking, setChecking] = react.useState(false);
			const recheck = async () => {
				if (checking) return;
				setChecking(true);
				try {
					await props.onRecheck();
				} finally {
					setChecking(false);
				}
			};
			const leadIn = props.reason === "api-key"
				? t("cfg.console.apiKey")
				: props.reason === "expired" ? t("cfg.console.expired") : t("cfg.console.hint");
			const command = "opencode auth login";
			const copyKeys = { copiedKey: "cfg.console.copied", failedKey: "cfg.console.copyFailed" };
			const stepRow = (key, text) => react_jsx_runtime.jsx("p", { style: PS.hint, children: text }, key);
			return react_jsx_runtime.jsx("div", {
				style: PS.usageBox,
				children: [
					react_jsx_runtime.jsx("div", { style: PS.guideTitle, children: t("cfg.console.guide.title") }, "guide-title"),
					react_jsx_runtime.jsx("p", { style: PS.hint, children: leadIn }, "guide-lead"),
					react_jsx_runtime.jsx("div", { style: PS.guideStep, children: [
						stepRow("guide-step1-text", t("cfg.console.guide.step1")),
						react_jsx_runtime.jsx("div", {
							style: PS.inviteRow,
							children: [
								react_jsx_runtime.jsx("code", { style: PS.guideCode, children: command }, "guide-command"),
								react_jsx_runtime.jsx(CopyButton, {
									t: t,
									value: command,
									label: t("cfg.console.copy.command"),
									...copyKeys
								}, "guide-step1-copy")
							]
						}, "guide-step1-row")
					] }, "guide-step1"),
					react_jsx_runtime.jsx("div", { style: PS.guideStep, children: [
						stepRow("guide-step2-text", t("cfg.console.guide.step2")),
						react_jsx_runtime.jsx("button", {
							type: "button",
							className: "dpu-cfg-button",
							style: checking || props.disabled === true
								? { ...PS.button, ...PS.buttonDisabled }
								: PS.button,
							disabled: checking || props.disabled === true,
							onClick: recheck,
							children: checking ? t("cfg.console.rechecking") : t("cfg.console.recheck")
						}, "guide-recheck")
					] }, "guide-step2")
				]
			});
		}

