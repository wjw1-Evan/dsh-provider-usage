// GENERATED FILE - do not edit; edit desktop/ui/app-parts/*.js and run: npm run build:desktop-ui
// (see desktop/ui/app-parts/index.mjs for the ordered part list)
/* Desktop companion for dsh-multi-provider-usage.
   Runs both inside the native panel and in a normal browser. */
(() => {
	"use strict";

	const NATIVE = Boolean(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.dshDesktop);
	const OPENCODE_CONSOLE_URL = "https://opencode.ai/console";
	const PANEL = document.getElementById("panel");
	const PROVIDERS_EL = document.getElementById("providers");
	const STATUS_LINE = document.getElementById("status-line");
	const STATUS_DOT = document.getElementById("status-dot");
	const UPDATED_EL = document.getElementById("updated");
	const STALE_BADGE = document.getElementById("stale-badge");
	const EXPECTED_LEGEND = document.getElementById("expected-legend");
	const REFRESH_BUTTON = document.getElementById("refresh-button");
	const SETTINGS_BUTTON = document.getElementById("settings-button");
	const HIDE_BUTTON = document.getElementById("hide-button");
	const SETTINGS_EL = document.getElementById("settings");
	const SETTINGS_TITLE = document.getElementById("settings-title");
	const SETTINGS_FORM = document.getElementById("settings-form");
	const SETTINGS_CLOSE = document.getElementById("settings-close");
	const SETTINGS_CANCEL = document.getElementById("settings-cancel");
	const SETTINGS_SAVE = document.getElementById("settings-save");
	const SETTINGS_STATUS = document.getElementById("settings-status");
	const SETTINGS_PATH = document.getElementById("config-path");
	const SETTINGS_WARNINGS = document.getElementById("settings-warnings");
	const SETTINGS_WARNINGS_LIST = document.getElementById("settings-warnings-list");
	const AUTO_REDEEM_TOGGLE = document.getElementById("auto-redeem-toggle");
	const AUTO_REDEEM_BEFORE = document.getElementById("auto-redeem-before");
	const REFRESH_SELECT = document.getElementById("refresh-select");
	const CACHE_SELECT = document.getElementById("cache-select");
	const SHOW_BALANCES = document.getElementById("show-balances");
	const LOW_BALANCE_WARN = document.getElementById("low-balance-warn");
	const LOW_BALANCE_CRITICAL = document.getElementById("low-balance-critical");
	const LOCALE_SELECT = document.getElementById("locale-select");
	const LAUNCH_TOGGLE = document.getElementById("launch-toggle");
	const LAUNCH_NOTE = document.getElementById("launch-note");
	const UPDATE_BADGE = document.getElementById("update-badge");
	const UPDATE_VERSION = document.getElementById("update-version");
	const UPDATE_STATUS = document.getElementById("update-status");
	const UPDATE_CHECK = document.getElementById("update-check");
	const TOAST = document.getElementById("toast");

	const PROVIDER_META = [
		{ id: "deepseek", name: "DeepSeek", short: "DS", order: 0 },
		{ id: "opencode-go", name: "OpenCode GO", short: "GO", order: 1 },
		{ id: "command-code", name: "Command Code", short: "CC", order: 2 },
		{ id: "glm", name: "GLM Code Plan", short: "GLM", order: 3 },
		{ id: "kimi", name: "Kimi Code", short: "K", order: 4 },
		{ id: "minimax", name: "MiniMax Coding Plan", short: "MM", order: 5 }
	];
	const PROVIDER_INDEX = {};
	for (const item of PROVIDER_META) PROVIDER_INDEX[item.id] = item;

	const REFRESH_VALUES = [15000, 30000, 60000, 120000, 300000];
	const CACHE_VALUES = [0, 15000, 30000, 60000, 300000];
	/** How long before its expiry a GLM reset card is used, shortest first. */
	const AUTO_REDEEM_VALUES = ["5m", "1h", "6h", "24h", "72h"];
	const DEFAULT_REFRESH_MS = 60000;
	/** How long a toast stays up, and how long its fade-out takes (the
	   `.toast.is-leaving` animation in style-parts/11-toast-motion.css). */
	const TOAST_HOLD_MS = 2800;
	const TOAST_LEAVE_MS = 120;
	const STRINGS = {
		zh: {
			"extra.title": "管理账号",
			"extra.pending": "请先保存或取消正在编辑的账号。",
			"extra.default": "默认账号",
			"extra.auto": "自动区域",
			"extra.source": "OpenCode 控制台令牌",
			"extra.aliasNeeded": "请输入不同的账号别名。",
			"extra.hint": "手动输入的密钥保存在钥匙串。别名可留空，或用大写字母、数字和下划线。每项单独保存，立即生效。",
			"extra.vendor": "服务商",
			"extra.alias": "别名（例如 WORK）",
			"extra.add": "添加账号",
			"extra.edit": "编辑",
			"extra.delete": "删除",
			"extra.confirm": "确认删除",
			"extra.keep": "留空保留当前密钥",
			"extra.invalid": "请检查账号、别名和密钥。每个服务商的别名需唯一，最多 16 个账号。",
			"extra.failed": "保存失败，请检查钥匙串权限。",
			"extra.snapshot": "本地快照可能来自上次登录的账号。Codex 读取本地会话额度记录，Claude Code 需先配置 dsh-quota-claude 状态栏命令。",
			"extra.balance": "余额",
			"extra.qwenTeam": "Qwen Token Plan 团队版",
			"extra.copilotKey": "填 copilot-cli 查询已登录账号的套餐额度。也可用 GitHub 细粒度令牌（Plan 只读）查个人用量，末尾可加 |credits=1000 或 |requests=300 设置本地月预算。",
			"extra.qwenTeamKey": "百炼 CLI 填 bl::席位ID 或 bl:work:席位ID。也可填 seat:席位ID:AccessKeyId:AccessKeySecret，只授权 GetSubscriptionSeatDetails。",
			"extra.qwenIndividualKey": "填 bl 使用当前百炼 CLI 配置，或指定 bl:work。也支持 console:控制台令牌。",
			"extra.qwenIndividual": "Qwen Token Plan 个人版",
			"usageOnly.credits": "已用 {used} 积分",
			"usageOnly.requests": "已用 {used} 次请求",
			"usageOnly.period": "{period} · 未提供额度上限",
			"setup.start": "请在设置中连接服务商",
			"setup.add": "＋ 添加服务商",
			"setup.show": "查看未配置项（{count}）",
			"setup.hide": "收起未配置项",
			"app.title": "DSH 额度",
			"action.refresh": "刷新",
			"action.settings": "设置",
			"action.hide": "隐藏",
			"action.close": "关闭",
			"action.resize": "拖动调整窗口大小",
			"status.loading": "正在读取用量…",
			"status.refreshing": "正在刷新…",
			"status.allGood": "{count} 个供应商均已更新",
			"status.partial": "{ok}/{total} 个供应商可用",
			"status.failed": "暂时无法读取用量",
			"status.cached": "显示缓存数据",
			"status.noProviders": "未启用任何供应商",
			"status.offline": "网络不可用，保留上次结果",
			"status.unauthorized": "未授权：请在 DSH 额度 桌面应用中打开此页面",
			"status.updated": "更新于 {time}",
			"chip.cached": "缓存",
			"chip.error": "错误",
			"chip.exceeded": "已超限",
			"window.rolling": "5 小时窗口",
			"window.five-hour": "5 小时窗口",
			"window.daily": "日窗口",
			"window.weekly": "周窗口",
			"window.copilot-premium": "高级请求",
			"window.copilot-budget": "自定月预算",
			"window.requests.title": "请求次数",
			"window.monthly": "月窗口",
			"window.billing-period": "计费周期",
			"balance.wallet.unavailable": "当前账户余额不可用",
			"balance.wallet.toppedUp": "现金 {amount}",
			"balance.wallet.granted": "赠送 {amount}",
			"balance.wallet.frozen": "冻结 {amount}",
			"balance.wallet.creditAvailable": "可用授信 {amount}",
			"balance.wallet.creditLimit": "授信上限 {amount}",
			"extra.mimoKey": "MiMo 余额使用 sk- 密钥，Token Plan 使用 tp- 密钥。",
			"window.mcp": "MCP 工具 （月）",
			"window.token": "Token 窗口",
			"window.other": "其他窗口",
			"window.noData": "暂无数据",
			"window.actual.legend": "实际",
			"window.actual.title": "实际用量 {actual}",
			"window.expected.legend": "预计剩余",
			"window.expected.legendTitle": "上方为实际用量，下方为预计剩余",
			"window.expected.title": "本窗口时间进度：已流逝 {elapsed}%，剩余 {remaining}%",
			"window.five-hour.hint": "5h",
			"window.mcp.hint": "月",
			"window.tokens.title": "Token 用量",
			"window.calls.title": "调用次数",
			"window.usage.title": "用量",
			"window.projection.short": "约 {date} 用尽",
			"window.projection.title": "按当前使用速度线性推算，仅供参考",
			"window.tokens.breakdown": "输入 {in} · 输出 {out}",
			"window.tokens.breakdown.cached": "输入 {in} · 输出 {out} · 缓存 {cached}",
			"window.tokens.requests": "{requests} 次请求",
			"window.tokens.cacheHit": "缓存命中 {rate}%",
			"window.models.text": "主要模型 {models}",
			"window.period.text": "周期 {start} → {end}（UTC）",
			"window.credits.remaining": "套餐剩余 {remaining} / {cap} 积分",
			"window.credits.title": "套餐额度（积分）",
			"window.credits.left": "剩余 {remaining}",
			"window.mcp.detail": "{name}: {usage}",
			"window.totals.text": "{requests} 次请求 · 成功率 {rate}%",
			"window.source.workspace": "工作区 {name}",
			"glm.stats.range": "近 {days} 天",
			"glm.stats.period": "本订阅周期 {start} 至 {end}",
			"glm.stats.periodPartial": "本订阅周期最近 {days} 天",
			"glm.stats.offPeakDetail": "非高峰用量 {rate}%",
			"plan.monthly": "月付",
			"plan.yearly": "年付",
			"plan.renews": "下次续费 {date}",
			"region.auto": "自动识别",
			"region.zai": "国际版",
			"region.bigmodel": "国内版",
			"region.cn": "国内版",
			"region.intl": "国际版",
			"region.custom": "自定义",
			"widget.region.title": "{provider} 版本：{region}（{base}）",
			"widget.account.title": "当前账号：{name}",
			"widget.tokens.metric": "Token：{v}",
			"peak.now": "高峰中",
			"peak.off": "非高峰",
			"peak.ends": "距高峰结束 {time}",
			"peak.starts": "距高峰开始 {time}",
			"peak.glm.window": "高峰时段 · 工作日 14:00–18:00（UTC+8）",
			"peak.glm.title": "GLM Code Plan：{window}\n现在 {clock}（UTC+8）· {state}",
			"peak.cc.window": "DeepSeek 高峰 · 工作日 09:00–12:00、14:00–18:00（UTC+8）",
			"peak.cc.title": "Command Code：{window}\n现在 {clock}（UTC+8）· {state}\n高峰全价，其余时间与周末半价",
			"peak.go.window": "DeepSeek 高峰 · 工作日 09:00–12:00、14:00–18:00（UTC+8）",
			"peak.go.title": "OpenCode GO：{window}\n现在 {clock}（UTC+8）· {state}\n仅 DeepSeek V4.1 Flash / V4 Pro：高峰按低谷价 2 倍计费，额度也按 2 倍消耗；其他模型不分峰谷",
			"status.exceeded": "已超限",
			"status.rate-limited": "限流中",
			"time.soon": "即将重置",
			"time.minutes": "{n}分",
			"time.hours": "{n}小时{m}分",
			"time.days": "{n}天{m}小时",
			"time.resetsAt": "重置于 {time}",
			"time.elapsed.title": "本窗口时间进度：已流逝 {pct}%，剩余 {rest}%",
			"balance.zen": "Zen 余额",
			"balance.extra": "额外余额",
			"balance.generic": "余额",
			"balance.title": "订阅外充值余额 {amount}（来源：{source}）",
			"balance.deepseek.title": "账户余额 {amount}（来源：{source}）",
			"balance.details.extra": "购买 {purchased} + 免费 {free}",
			"balance.deepseek.split": "充值 {toppedUp} · 赠送 {granted}",
			"balance.deepseek.unavailable": "余额不足，DeepSeek 接口可能拒绝请求",
			"balance.delta.title": "本轮余额变化：{from} → {to}",
			"balance.recharge.title": "打开 OpenCode Console 充值",
			"balance.none": "余额 —",
			"balance.none.title": "充值余额不可用：{error}",
			"balance.setup": "配置余额",
			"balance.setup.title": "没有可用的 OpenCode 控制台 OAuth 登录，无法读取充值余额（API Key 登录不含余额，令牌过期也会如此）。点击打开设置，按说明配置控制台令牌。",
			"balance.deepseek.setup.title": "没有可用的 DeepSeek 凭据：既未登录 DSH 账户，也没有 API Key。点击打开设置，或设置 DEEPSEEK_API_KEY。",
			"balance.missing": "无充值额度",
			"balance.missing.title": "Command Code 的 credits 接口未返回购买或免费额度，因此没有充值余额可显示。",
			"provider.noData": "没有可显示的额度窗口",
			"glm.reset.label": "重置卡",
			"glm.reset.fiveHour": "5 小时卡",
			"glm.reset.week": "周卡",
			"glm.reset.count": "{type} ×{count}",
			"glm.reset.expires": "{date} 到期",
			"glm.reset.title": "GLM 重置卡（可用）",
			"glm.reset.card": "{type} · {grantType} · {expireTime}（UTC+8）",
			"glm.reset.cardPlain": "{type} · {expireTime}（UTC+8）",
			"glm.reset.note": "使用后恢复该额度满额并重新计时；仅列出当前可用的卡。",
			"glm.reset.autoIn": "{time}后自动使用",
			"glm.reset.autoUsed": "已自动用 {n} 张",
			"glm.reset.autoMark": "将自动使用",
			"glm.reset.autoPolicy": "将在到期前 {lead}自动使用最早到期的一张。",
			"glm.reset.autoOff": "自动使用已关闭，可在设置中开启。",
			"glm.reset.autoUsedAt": "已于 {time} 自动使用{type}。",
			"glm.reset.autoFailed": "{time} 自动使用失败：{message}",
			"glm.reset.autoFailedShort": "自动使用失败",
			"glm.reset.lead.5m": "5 分钟",
			"glm.reset.lead.1h": "1 小时",
			"glm.reset.lead.6h": "6 小时",
			"glm.reset.lead.24h": "24 小时",
			"glm.reset.lead.72h": "3 天",
			"glm.reset.autoUsedToast": "已自动使用一张{type}",
			"provider.retry": "重试",
			"provider.error": "读取失败",
			"error.no-subscription": "当前账号没有 OpenCode GO 订阅，暂时读不到用量。开通订阅后会自动恢复；如果不需要，可在设置中关闭 OpenCode GO。",
			"provider.disabled": "已停用",
			"provider.usesKey": "凭据：{ref}",
			"provider.usesStore": "未设置凭据引用",
			"empty.title": "还没有可显示的用量",
			"empty.body": "在设置中启用至少一个供应商。密钥来自应用进程的环境变量。",
			"empty.action": "打开设置",
			"settings.title": "设置",
			"settings.subtitle": "设置只保存在这台 Mac 上。",
			"settings.providers": "服务商列表",
			"discovery.more": "更多服务商和账号",
			"discovery.empty": "暂未检测到服务商，请展开下方设置。",
			"discovery.local": "检测到本地登录",
			"discovery.key": "检测到环境变量密钥",
			"discovery.import": "存入钥匙串并启用",
			"discovery.snapshot": "本地快照 · 可选",
			"settings.resetCards": "GLM 重置卡",
			"settings.autoRedeem": "到期前自动使用",
			"settings.autoRedeemBefore": "提前多久自动使用",
			"settings.autoRedeemHint": "用卡不可撤销：卡进入提前期后，每次检查最多用掉最早到期的一张。这台 Mac 需保持清醒并联网。",
			"settings.refresh": "刷新",
			"settings.interval": "刷新间隔",
			"settings.cache": "结果复用",
			"settings.appearance": "外观",
			"settings.panelMode": "面板位置",
			"settings.mode.floating": "悬浮在窗口上方",
			"settings.mode.desktop": "贴在桌面上",
			"settings.showBalances": "显示余额",
			"settings.lowBalanceWarn": "余额≤此值转黄",
			"settings.lowBalanceCritical": "余额≤此值转红",
			"settings.language": "语言",
			"settings.startup": "启动",
			"settings.launchAtLogin": "登录时打开",
			"settings.credentials": "密钥",
			"settings.credentialsBody": "启动时会自动启用环境中发现的新服务商，只记录变量名。已配置、停用或移除的服务商不会被重新添加。手动保存密钥时会将旧配置中的密钥迁移到钥匙串。",
			"settings.fileBody": "设置文件：",
			"settings.warnings": "设置文件中被忽略的值：",
			"credentials.opencodeGo": "OpenCode GO API 密钥",
			"credentials.deepseek": "DeepSeek API 密钥",
			"credentials.opencodeConsole": "OpenCode 控制台令牌",
			"credentials.commandCode": "Command Code API 密钥",
			"credentials.glm": "GLM API 密钥",
			"credentials.kimi": "Kimi Code API 密钥",
			"credentials.minimax": "MiniMax API 密钥",
			"credentials.placeholder": "输入密钥",
			"credentials.save": "保存",
			"credentials.clear": "清除",
			"credentials.saving": "保存中…",
			"credentials.legacy": "已保存到 desktop.json。",
			"credentials.saved": "已保存到 macOS 钥匙串。",
			"credentials.fromEnv": "当前来自环境变量 {ref}。",
			"credentials.missing": "未配置。",
			"credentials.saveFailed": "保存失败：{error}",
			"credentials.cleared": "已清除。",
			"settings.cancel": "取消",
			"settings.save": "保存",
			"settings.saving": "正在保存…",
			"settings.saved": "设置已保存",
			"settings.saveFailed": "保存失败：{error}",
			"settings.loadFailed": "无法读取设置，请确认本地服务正在运行。",
			"settings.launchFailed": "无法更新登录项：{error}",
			"settings.launchUnavailable": "应用尚未安装到 ~/Applications。",
			"settings.launchEnabled": "登录时将自动启动。",
			"settings.launchDisabled": "登录时不会自动启动。",
			"settings.launchUpdating": "正在更新登录项…",
			"settings.browserOnly": "浏览器预览中无法更改面板位置。",
			"settings.updates": "更新",
			"settings.updateCurrent": "当前版本",
			"settings.updateHint": "发现新版本会自动下载、构建并重启，无需确认。",
			"settings.updateCheckNow": "检查并更新",
			"settings.updateIdle": "启动时会自动检查并安装更新。",
			"update.available": "v{v}",
			"update.availableTitle": "新版本 v{v} 可用；点击更新",
			"update.running": "更新中…",
			"update.running.title": "正在下载、校验并构建 v{v}，完成后应用会自动重启",
			"update.failed": "更新失败",
			"update.failed.title": "更新失败：{error}",
			"update.checking": "检查中…",
			"update.upToDate": "已是最新版本 v{v}",
			"update.checkFailed": "无法检查更新：{error}",
			"update.started": "正在更新到 v{v}，应用会自动重启",
			"update.restarting": "更新完成，应用正在重启…",
			"update.devBuild": "当前是开发版，不能自动替换；请在检出目录运行 npm run desktop:install。",
			"update.noBuildTools": "需要 Xcode Command Line Tools 才能构建更新。请先运行 xcode-select --install。",
			"update.bundleMismatch": "运行版本与已安装版本不一致，请先重新安装 app。",
			"update.inProgress": "已有更新正在进行。",
			"update.unsupported": "当前安装不支持自动更新：{reason}",
			"update.error.update-check-failed": "检查更新失败：{message}",
			"update.error.update-not-available": "该版本已不是最新版本，请重新检查。",
			"update.error.update-in-progress": "已有更新正在进行。",
			"update.error.update-unsupported": "当前安装不支持自动更新。",
			"update.error.version-invalid": "更新版本无效。",
			"update.error.update-failed": "更新失败：{message}",
			"locale.auto": "跟随系统",
			"locale.zh": "中文",
			"locale.en": "English",
			"cache.off": "不复用",
			"duration.seconds": "{n} 秒",
			"duration.minutes": "{n} 分钟",
			"toast.hideUnavailable": "隐藏功能仅在桌面应用中可用。"
		},
		en: {
			"extra.title": "Manage accounts",
			"extra.pending": "Save or cancel the account draft first.",
			"extra.default": "Default",
			"extra.auto": "Auto region",
			"extra.source": "OpenCode console token",
			"extra.aliasNeeded": "Choose a different account alias.",
			"extra.hint": "Keys entered here stay in Keychain. Optional aliases use A–Z, digits and underscores. Each change here saves separately and takes effect immediately.",
			"extra.vendor": "Provider",
			"extra.alias": "Alias (e.g. WORK)",
			"extra.add": "Add account",
			"extra.edit": "Edit",
			"extra.delete": "Delete",
			"extra.confirm": "Confirm delete",
			"extra.keep": "Leave blank to keep key",
			"extra.invalid": "Check provider, alias and key. Use a unique alias per provider, up to 16 accounts.",
			"extra.failed": "Could not save. Check Keychain access.",
			"extra.snapshot": "Local snapshots can reflect an earlier login. Codex reads local session quota records. Claude Code requires the dsh-quota-claude statusLine command.",
			"extra.balance": "Balance",
			"extra.qwenTeam": "Qwen Token Plan Team",
			"extra.copilotKey": "Use copilot-cli for the signed-in plan quota or a fine-grained GitHub token (Plan read) for personal usage. Append |credits=1000 or |requests=300 for a local monthly budget.",
			"extra.qwenTeamKey": "Use bl::seatId or bl:work:seatId with Bailian CLI. Alternatively use seat:seatId:AccessKeyId:AccessKeySecret with only GetSubscriptionSeatDetails permission.",
			"extra.qwenIndividualKey": "Use bl for your current Bailian CLI profile, bl:work for a named profile or console:token.",
			"extra.qwenIndividual": "Qwen Token Plan Individual",
			"usageOnly.credit": "{used} credit used",
			"usageOnly.request": "{used} request used",
			"usageOnly.credits": "{used} credits used",
			"usageOnly.requests": "{used} requests used",
			"usageOnly.period": "{period} · No limit reported",
			"setup.start": "Connect a provider in Settings",
			"setup.add": "+ Add provider",
			"setup.show": "Show unconfigured ({count})",
			"setup.hide": "Hide unconfigured",
			"app.title": "DSH Quota",
			"action.refresh": "Refresh",
			"action.settings": "Settings",
			"action.hide": "Hide",
			"action.close": "Close",
			"action.resize": "Drag to resize",
			"status.loading": "Loading usage…",
			"status.refreshing": "Refreshing…",
			"status.allGood": "All {count} providers are up to date",
			"status.partial": "{ok} of {total} providers available",
			"status.failed": "Usage is unavailable right now",
			"status.cached": "Showing cached results",
			"status.noProviders": "No providers enabled",
			"status.offline": "Network unavailable — keeping the last results",
			"status.unauthorized": "Unauthorized: open this page inside the DSH Quota desktop app",
			"status.updated": "Updated {time}",
			"chip.cached": "Cached",
			"chip.error": "Error",
			"chip.exceeded": "Exceeded",
			"window.rolling": "5-hour window",
			"window.five-hour": "5-hour window",
			"window.daily": "Daily",
			"window.weekly": "Weekly",
			"window.copilot-premium": "Premium requests",
			"window.copilot-budget": "Custom monthly budget",
			"window.requests.title": "Requests",
			"window.monthly": "Monthly",
			"window.billing-period": "Billing period",
			"balance.wallet.unavailable": "Account balance unavailable",
			"balance.wallet.toppedUp": "Cash {amount}",
			"balance.wallet.granted": "Granted {amount}",
			"balance.wallet.frozen": "Frozen {amount}",
			"balance.wallet.creditAvailable": "Available credit {amount}",
			"balance.wallet.creditLimit": "Credit limit {amount}",
			"extra.mimoKey": "Use an sk- key for MiMo balance or a tp- key for Token Plan.",
			"window.mcp": "MCP tools (monthly)",
			"window.token": "Token window",
			"window.other": "Other window",
			"window.noData": "No data",
			"window.actual.legend": "Actual",
			"window.actual.title": "Actual usage {actual}",
			"window.expected.legend": "Expected remaining",
			"window.expected.legendTitle": "Top bar: actual usage · bottom bar: expected remaining",
			"window.expected.title": "Window time: {elapsed}% elapsed, {remaining}% left",
			"window.five-hour.hint": "5h",
			"window.mcp.hint": "mo",
			"window.tokens.title": "Token usage",
			"window.calls.title": "Tool calls",
			"window.usage.title": "Usage",
			"window.projection.short": "runs out ~{date}",
			"window.projection.title": "Linear projection from the current burn rate; rough estimate",
			"window.tokens.breakdown": "{in} in · {out} out",
			"window.tokens.breakdown.cached": "{in} in · {out} out · {cached} cached",
			"window.tokens.requests": "{requests} requests",
			"window.tokens.cacheHit": "cache hit {rate}%",
			"window.models.text": "Top models {models}",
			"window.period.text": "Period {start} → {end} (UTC)",
			"window.credits.remaining": "Plan credits left {remaining} / {cap}",
			"window.credits.title": "Plan credits",
			"window.credits.left": "{remaining} left",
			"window.mcp.detail": "{name}: {usage}",
			"window.totals.text": "{requests} requests · {rate}% success",
			"window.source.workspace": "Workspace {name}",
			"glm.stats.range": "Last {days} days",
			"glm.stats.period": "Subscription period {start} → {end}",
			"glm.stats.periodPartial": "Last {days} days of this subscription period",
			"glm.stats.offPeakDetail": "off-peak usage {rate}%",
			"plan.monthly": "monthly",
			"plan.yearly": "yearly",
			"plan.renews": "renews {date}",
			"region.auto": "auto-detect",
			"region.zai": "International",
			"region.bigmodel": "China",
			"region.cn": "China",
			"region.intl": "International",
			"region.custom": "Custom",
			"widget.region.title": "{provider} version: {region} ({base})",
			"widget.account.title": "Active account: {name}",
			"widget.tokens.metric": "Token: {v}",
			"peak.now": "Peak",
			"peak.off": "Off-peak",
			"peak.ends": "peak ends in {time}",
			"peak.starts": "peak starts in {time}",
			"peak.glm.window": "Peak hours · Mon–Fri 14:00–18:00 (UTC+8)",
			"peak.glm.title": "GLM Code Plan: {window}\nNow {clock} (UTC+8) · {state}",
			"peak.cc.window": "DeepSeek peak · Mon–Fri 09:00–12:00, 14:00–18:00 (UTC+8)",
			"peak.cc.title": "Command Code: {window}\nNow {clock} (UTC+8) · {state}\nFull price at peak; half price off-peak and all weekend",
			"peak.go.window": "DeepSeek peak · Mon–Fri 09:00–12:00, 14:00–18:00 (UTC+8)",
			"peak.go.title": "OpenCode GO: {window}\nNow {clock} (UTC+8) · {state}\nDeepSeek V4.1 Flash / V4 Pro only: peak bills at twice the off-peak price and drains the allowance twice as fast; other models are flat",
			"status.exceeded": "exceeded",
			"status.rate-limited": "rate-limited",
			"time.soon": "resets soon",
			"time.minutes": "{n}m",
			"time.hours": "{n}h{m}m",
			"time.days": "{n}d{m}h",
			"time.resetsAt": "resets at {time}",
			"time.elapsed.title": "Window time: {pct}% elapsed, {rest}% left",
			"balance.zen": "Zen balance",
			"balance.extra": "Extra balance",
			"balance.generic": "Balance",
			"balance.title": "Top-up balance {amount} (source: {source})",
			"balance.deepseek.title": "Account balance {amount} (source: {source})",
			"balance.details.extra": "purchased {purchased} + free {free}",
			"balance.deepseek.split": "Topped up {toppedUp} · Granted {granted}",
			"balance.deepseek.unavailable": "Balance too low; DeepSeek may reject requests",
			"balance.delta.title": "Balance change: {from} → {to}",
			"balance.recharge.title": "Open the OpenCode Console to top up",
			"balance.none": "Balance —",
			"balance.none.title": "Top-up balance unavailable: {error}",
			"balance.setup": "Set up",
			"balance.setup.title": "No usable OpenCode console OAuth login, so the top-up balance cannot be read (API-key logins carry no balance, and expired sessions fail too). Click to open Settings for the console-token setup.",
			"balance.deepseek.setup.title": "No usable DeepSeek credential: neither a DSH account sign-in nor an API key. Open Settings, or set DEEPSEEK_API_KEY.",
			"balance.missing": "No top-up",
			"balance.missing.title": "Command Code's credits response carried no purchased or free credits, so there is no top-up balance to show.",
			"provider.noData": "No quota windows to show",
			"glm.reset.label": "Reset cards",
			"glm.reset.fiveHour": "5h card",
			"glm.reset.week": "Weekly card",
			"glm.reset.count": "{type} ×{count}",
			"glm.reset.expires": "expires {date}",
			"glm.reset.title": "GLM reset cards (available)",
			"glm.reset.card": "{type} · {grantType} · {expireTime} (UTC+8)",
			"glm.reset.cardPlain": "{type} · {expireTime} (UTC+8)",
			"glm.reset.note": "Using one restores that allowance in full and restarts its period; only cards available now are listed.",
			"glm.reset.autoIn": "auto-use in {time}",
			"glm.reset.autoUsed": "{n} used automatically",
			"glm.reset.autoMark": "will be used automatically",
			"glm.reset.autoPolicy": "The card that expires first is used automatically {lead} before it expires.",
			"glm.reset.autoOff": "Automatic use is off; turn it on in Settings.",
			"glm.reset.autoUsedAt": "{type} used automatically at {time}.",
			"glm.reset.autoFailed": "{time}: automatic use failed: {message}",
			"glm.reset.autoFailedShort": "automatic use failed",
			"glm.reset.lead.5m": "5 minutes",
			"glm.reset.lead.1h": "1 hour",
			"glm.reset.lead.6h": "6 hours",
			"glm.reset.lead.24h": "24 hours",
			"glm.reset.lead.72h": "3 days",
			"glm.reset.autoUsedToast": "{type} used automatically",
			"provider.retry": "Retry",
			"provider.error": "Read failed",
			"error.no-subscription": "This account has no OpenCode GO subscription, so usage can't be read yet. It will come back once the subscription is active — or turn OpenCode GO off in Settings if you don't need it.",
			"provider.disabled": "Disabled",
			"provider.usesKey": "Key: {ref}",
			"provider.usesStore": "No credential reference configured",
			"empty.title": "No usage to show yet",
			"empty.body": "Enable at least one provider in Settings. Keys come from the app’s process environment.",
			"empty.action": "Open settings",
			"settings.title": "Settings",
			"settings.subtitle": "Settings stay on this Mac.",
			"settings.providers": "Providers",
			"discovery.more": "More providers and accounts",
			"discovery.empty": "No providers detected. Expand the section below to connect one.",
			"discovery.local": "Local sign-in detected",
			"discovery.key": "Environment key detected",
			"discovery.import": "Save to Keychain & enable",
			"discovery.snapshot": "Local snapshot · optional",
			"settings.resetCards": "GLM reset cards",
			"settings.autoRedeem": "Use before expiry",
			"settings.autoRedeemBefore": "This long before expiry",
			"settings.autoRedeemHint": "Using a card cannot be undone: once a card enters its lead, at most one — the earliest to expire — is used per check. This Mac must stay awake and online.",
			"settings.refresh": "Refresh",
			"settings.interval": "Refresh every",
			"settings.cache": "Reuse results for",
			"settings.appearance": "Appearance",
			"settings.panelMode": "Panel position",
			"settings.mode.floating": "Float above windows",
			"settings.mode.desktop": "On the desktop",
			"settings.showBalances": "Show balances",
			"settings.lowBalanceWarn": "Amber at balance",
			"settings.lowBalanceCritical": "Red at balance",
			"settings.language": "Language",
			"settings.startup": "Startup",
			"settings.launchAtLogin": "Open at login",
			"settings.credentials": "Credentials",
			"settings.credentialsBody": "At launch, new providers are enabled using environment variable names only. Configured, disabled or removed providers are skipped. Saving a key moves legacy keys from desktop.json to Keychain.",
			"settings.fileBody": "Settings file:",
			"settings.warnings": "Ignored values in the settings file:",
			"credentials.opencodeGo": "OpenCode GO API key",
			"credentials.deepseek": "DeepSeek API key",
			"credentials.opencodeConsole": "OpenCode console token",
			"credentials.commandCode": "Command Code API key",
			"credentials.glm": "GLM API key",
			"credentials.kimi": "Kimi Code API key",
			"credentials.minimax": "MiniMax API key",
			"credentials.placeholder": "Enter a key",
			"credentials.save": "Save",
			"credentials.clear": "Clear",
			"credentials.saving": "Saving…",
			"credentials.legacy": "Saved in desktop.json.",
			"credentials.saved": "Saved in macOS Keychain.",
			"credentials.fromEnv": "Currently from environment variable {ref}.",
			"credentials.missing": "Not configured.",
			"credentials.saveFailed": "Could not save: {error}",
			"credentials.cleared": "Cleared.",
			"settings.cancel": "Cancel",
			"settings.save": "Save",
			"settings.saving": "Saving…",
			"settings.saved": "Settings saved",
			"settings.saveFailed": "Could not save: {error}",
			"settings.loadFailed": "Could not read settings. Check that the local service is running.",
			"settings.launchFailed": "Could not update the login item: {error}",
			"settings.launchUnavailable": "The app is not installed in ~/Applications yet.",
			"settings.launchEnabled": "Starts automatically at login.",
			"settings.launchDisabled": "Does not start at login.",
			"settings.launchUpdating": "Updating the login item…",
			"settings.browserOnly": "Panel position can only be changed in the desktop app.",
			"settings.updates": "Updates",
			"settings.updateCurrent": "Current version",
			"settings.updateHint": "A new version downloads, builds and restarts the app automatically — no confirmation.",
			"settings.updateCheckNow": "Check and update",
			"settings.updateIdle": "Updates are checked and installed automatically at launch.",
			"update.available": "v{v}",
			"update.availableTitle": "Version v{v} is available; click to update",
			"update.running": "Updating…",
			"update.running.title": "Downloading, verifying and building v{v}; the app will restart when done",
			"update.failed": "Update failed",
			"update.failed.title": "Update failed: {error}",
			"update.checking": "Checking…",
			"update.upToDate": "Up to date (v{v})",
			"update.checkFailed": "Could not check for updates: {error}",
			"update.started": "Updating to v{v}; the app will restart",
			"update.restarting": "Update installed; the app is restarting…",
			"update.devBuild": "This is a development build; run npm run desktop:install from the checkout to update.",
			"update.noBuildTools": "Xcode Command Line Tools are required to build updates. Run xcode-select --install first.",
			"update.bundleMismatch": "The running and installed versions differ; reinstall the app first.",
			"update.inProgress": "An update is already running.",
			"update.unsupported": "This installation cannot update automatically: {reason}",
			"update.error.update-check-failed": "Could not check for updates: {message}",
			"update.error.update-not-available": "That version is no longer the latest; check again.",
			"update.error.update-in-progress": "An update is already running.",
			"update.error.update-unsupported": "This installation cannot update automatically.",
			"update.error.version-invalid": "The update version is invalid.",
			"update.error.update-failed": "Update failed: {message}",
			"locale.auto": "System",
			"locale.zh": "中文",
			"locale.en": "English",
			"cache.off": "Do not reuse",
			"duration.seconds": "{n} sec",
			"duration.minutes": "{n} min",
			"toast.hideUnavailable": "Hiding the panel only works in the desktop app."
		}
	};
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

	const PANEL_MODES = ["floating", "desktop"];
	const DEFAULT_PANEL_MODE = "floating";
	const LOCALES = ["auto", "zh", "en"];

	// Display preferences come back from the server (which persists whatever the
	// client last sent) and are forwarded to the native shell or echoed back in
	// later PATCHes, so they are clamped to known values on this side as well.
	function normalizePanelMode(value) {
		return PANEL_MODES.indexOf(value) >= 0 ? value : DEFAULT_PANEL_MODE;
	}

	function normalizeLocale(value) {
		return LOCALES.indexOf(value) >= 0 ? value : "auto";
	}

	/** The configured provider order limited to providers this build knows. */
	function providerOrder() {
		const order = state.config && Array.isArray(state.config.providerOrder) ? state.config.providerOrder : [];
		return order.filter((id) => typeof id === "string" && Object.prototype.hasOwnProperty.call(PROVIDER_INDEX, id));
	}

	function setLanguage(next) {
		lang = next === "zh" ? "zh" : "en";
		locale = lang === "zh" ? "zh-CN" : "en-US";
		document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
		applyStaticStrings();
		renderUpdate();
	}

	function applyStaticStrings() {
		document.querySelectorAll("[data-i18n]").forEach((node) => {
			node.textContent = t(node.getAttribute("data-i18n"));
		});
		document.querySelectorAll("[data-i18n-aria]").forEach((node) => {
			const label = t(node.getAttribute("data-i18n-aria"));
			node.setAttribute("aria-label", label);
			node.setAttribute("title", label);
		});
		const panelModeNote = document.getElementById("panel-mode-note");
		if (panelModeNote) panelModeNote.textContent = t("settings.browserOnly");
		if (EXPECTED_LEGEND) EXPECTED_LEGEND.title = t("window.expected.legendTitle");
		document.title = t("app.title");
	}

	// Keep the cached formatters local to the current panel language.
	let formatLocale;
	const formats = new Map();
	function panelFormatter(key, create) {
		if (formatLocale !== locale) {
			formats.clear();
			formatLocale = locale;
		}
		if (!formats.has(key)) {
			// Currency codes come from the upstream account.
			if (formats.size >= 16) formats.clear();
			formats.set(key, create());
		}
		return formats.get(key);
	}

	function formatUpdated(iso) {
		if (!iso) return "—";
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return "—";
		return panelFormatter("clock", () => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" })).format(date);
	}

	/**
	 * Countdown to a window reset, worded like the DSH widget: minutes under an
	 * hour, then hours + minutes, then days + hours. The absolute reset time
	 * stays in the hover title so the shorter text loses no information.
	 */
	function resetLabel(iso) {
		if (!iso) return "";
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return "";
		const diff = date.getTime() - Date.now();
		if (diff < 60000) return t("time.soon");
		return durationLabel(Math.floor(diff / 60000));
	}

	function durationLabel(minutes) {
		if (minutes < 60) return t("time.minutes", { n: minutes });
		const hours = Math.floor(minutes / 60);
		if (hours < 24) return t("time.hours", { n: hours, m: minutes % 60 });
		return t("time.days", { n: Math.floor(hours / 24), m: hours % 24 });
	}

	/**
	 * Countdown until a reset card is spent automatically. Unlike `resetLabel`
	 * it never falls back to 「即将重置」: a card inside its last minute is
	 * still a card about to be used, so it reads as one minute. "" when the
	 * moment is unknown.
	 */
	function cardCountdown(expireAt) {
		const at = numberOf(expireAt);
		if (at === null) return "";
		return durationLabel(Math.floor(Math.max(60000, at - Date.now()) / 60000));
	}

	function resetTitle(iso) {
		if (!iso) return "";
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return "";
		try {
			return t("time.resetsAt", { time: date.toLocaleString(locale) });
		} catch (error) {
			return date.toISOString();
		}
	}

	/** Local date+time for the reset-card journal stamps; "" when invalid. */
	function formatDateTime(value) {
		const at = numberOf(value);
		if (at === null) return "";
		try {
			return new Date(at).toLocaleString(locale, { hour12: false });
		} catch (error) {
			return new Date(at).toISOString();
		}
	}

	// Fraction of a quota window still left if the quota were spent evenly.
	// At the start of a window this is 1; at reset it is 0, so the expected bar
	// shows the remaining share rather than the consumed share.
	function expectedRemainingFraction(window) {
		const resetsAt = window && window.resetsAt ? new Date(window.resetsAt).getTime() : NaN;
		const windowMs = numberOf(window && window.windowMs);
		if (!Number.isFinite(resetsAt) || windowMs === null || windowMs <= 0) return null;
		const elapsed = (windowMs - (resetsAt - Date.now())) / windowMs;
		return Number.isFinite(elapsed) ? Math.max(0, Math.min(1, 1 - elapsed)) : null;
	}

	function expectedTitle(remaining) {
		const remainingPct = Math.round(remaining * 100);
		return t("window.expected.title", {
			elapsed: 100 - remainingPct,
			remaining: remainingPct
		});
	}

	function numberOf(value) {
		if (value === null || value === undefined || value === "") return null;
		const number = Number(value);
		return Number.isFinite(number) ? number : null;
	}

	function formatPercent(percent) {
		const value = numberOf(percent);
		if (value === null) return t("window.noData");
		if (value > 0 && value < 0.05) return "<0.1%";
		// One decimal, with a trailing ".0" stripped: 39.6% like the DSH widget,
		// not a rounded 40% that hides a small change.
		return String(Math.round(value * 10) / 10) + "%";
	}

	/** Rate text without the "%" sign (the calling template appends it). */
	function formatRate(rate) {
		const value = numberOf(rate);
		if (value === null) return "";
		if (value > 0 && value < 0.05) return "<0.1";
		return String(Math.round(value * 10) / 10);
	}

	/** zh counts in 万/亿; en counts in K/M/B. */
	function unitLocale() {
		return lang === "zh" ? "zh" : "en";
	}

	/** Full count with thousands separators. */
	function formatTokens(value) {
		const number = numberOf(value);
		if (number === null || number < 0) return "";
		return String(Math.round(number)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
	}

	function compactText(value, scale) {
		return (Math.round(value / scale * 10) / 10).toFixed(1).replace(/\.0$/, "");
	}

	/** Compact number with a unit ("19.8亿" / "2B"); "" for invalid input. */
	function formatCompact(value) {
		const number = numberOf(value);
		if (number === null || number < 0) return "";
		if (unitLocale() === "zh") {
			if (number >= 999.5e9) return compactText(number, 1e12) + "万亿";
			if (number >= 9999.5e4) return compactText(number, 1e8) + "亿";
			if (number >= 9999.5) return compactText(number, 1e4) + "万";
		} else {
			if (number >= 999.5e9) return compactText(number, 1e12) + "T";
			if (number >= 999.5e6) return compactText(number, 1e9) + "B";
			if (number >= 999.5e3) return compactText(number, 1e6) + "M";
			if (number >= 999.5) return compactText(number, 1e3) + "K";
		}
		return formatTokens(number);
	}

	/** Credit amount with enough precision for small fractional usage. */
	function formatCreditValue(value) {
		const number = numberOf(value);
		if (number === null || number < 0) return "";
		if (number === 0) return "0";
		if (number >= 1000) return formatTokens(number);
		if (number >= 10) return String(Math.round(number * 10) / 10);
		if (number >= 1) return String(Math.round(number * 100) / 100);
		return String(Math.round(number * 1000) / 1000);
	}

	/** Compact "used / cap" pair for credit and tool-call windows. */
	function formatUsagePair(window) {
		const used = numberOf(window && window.used);
		const cap = numberOf(window && window.cap);
		if (used === null || used < 0 || cap === null || cap <= 0) return "";
		if (window.unit === "credits") return formatCreditValue(used) + " / " + formatCreditValue(cap);
		return formatCompact(used) + " / " + formatCompact(cap);
	}

	/** Compact signed delta without a currency symbol, e.g. -0.1. */
	function formatDeltaShort(change) {
		if (!change || numberOf(change.amount) === null) return "";
		const amount = Math.abs(change.amount) < 0.005 ? 0 : change.amount;
		const text = Math.abs(amount).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
		return (amount < 0 ? "-" : "+") + text;
	}

	/**
	 * Balance tone: at or below the critical threshold reads as critical (red),
	 * at or below the warn threshold as low (amber), otherwise the normal green.
	 * The thresholds are settings (desktop.json), in the currency unit; the
	 * defaults are the historic fixed 5 / 1.
	 */
	function balanceTone(balance) {
		const amount = balance ? numberOf(balance.amount) : null;
		if (amount === null) return "";
		const config = state.config && typeof state.config === "object" ? state.config : {};
		const warn = numberOf(config.lowBalanceWarn) ?? 5;
		const critical = Math.min(numberOf(config.lowBalanceCritical) ?? 1, warn);
		if (amount <= critical) return "is-critical";
		if (amount <= warn) return "is-low";
		return "";
	}

	function formatMoney(amount, currency) {
		const value = numberOf(amount);
		if (value === null) return "—";
		const code = typeof currency === "string" && /^[A-Z]{3}$/.test(currency) ? currency : "USD";
		try {
			return panelFormatter(code, () => new Intl.NumberFormat(locale, {
				style: "currency",
				currency: code,
				currencyDisplay: "narrowSymbol",
				minimumFractionDigits: 2,
				maximumFractionDigits: 2
			})).format(value);
		} catch (error) {
			return value.toFixed(2) + " " + code;
		}
	}

	function formatDuration(ms) {
		const seconds = Math.round(Number(ms) / 1000);
		if (!Number.isFinite(seconds) || seconds <= 0) return t("cache.off");
		if (seconds < 60) return t("duration.seconds", { n: seconds });
		return t("duration.minutes", { n: Math.round(seconds / 60) });
	}

	function refreshInterval() {
		const value = Number(state.config && state.config.refreshMs);
		if (!Number.isFinite(value)) return DEFAULT_REFRESH_MS;
		return Math.min(1800000, Math.max(15000, value));
	}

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
	// ── usage metrics shared by the panel cards ───────────────────────
	//
	// The standalone panel renders the same canonical snapshot as the DSH
	// widget, so it can tell the same story: the absolute used/cap pair behind
	// a window, token totals on monthly rows, the projected run-out date, the
	// seven-day GLM summary and the live peak-hours hint.

	/**
	 * The window whose percentage is shown on the provider header: the most
	 * constrained one (highest percentage), so an exhausted weekly window is
	 * not hidden behind a just-reset 5-hour window. Ties prefer the plan's main
	 * window (monthly, then 5-hour) for a stable label.
	 */
	function primaryWindow(provider) {
		if (!provider || !Array.isArray(provider.windows)) return null;
		const candidates = provider.windows.filter((window) => window && numberOf(window.percent) !== null);
		if (candidates.length === 0) return null;
		const rank = (window) => window.key === "monthly" ? 0 : (window.key === "rolling" || window.key === "five-hour") ? 1 : 2;
		return candidates.reduce((best, window) => {
			const delta = numberOf(window.percent) - numberOf(best.percent);
			if (delta > 0) return window;
			if (delta < 0) return best;
			return rank(window) < rank(best) ? window : best;
		});
	}

	function primaryPercent(provider) {
		const window = primaryWindow(provider);
		return window ? numberOf(window.percent) : null;
	}

	function statusText(status) {
		if (typeof status !== "string" || status === "" || status === "ok") return "";
		const key = "status." + status;
		const label = t(key);
		return label === key ? status : label;
	}

	// ── peak hours (GLM, Command Code/DeepSeek, OpenCode GO/DeepSeek) ─
	//
	// These vendors schedule their weekdays on the Beijing clock (UTC+8), so the
	// state is a fixed shift rather than the Mac's local zone. The quota APIs
	// report single percentages with no peak split; the hint only says which
	// hours the vendor treats as peak and never changes the numbers. OpenCode GO
	// prices only its DeepSeek models on the schedule (the catalog's ×2
	// multiplier); every other Go model is flat.
	const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
	const GLM_PEAK_WINDOWS = [[14 * 60, 18 * 60]];
	const COMMAND_CODE_PEAK_WINDOWS = [[9 * 60, 12 * 60], [14 * 60, 18 * 60]];
	const OPENCODE_GO_PEAK_WINDOWS = [[9 * 60, 12 * 60], [14 * 60, 18 * 60]];
	const PEAK_HINTS = {
		glm: { windows: GLM_PEAK_WINDOWS, windowKey: "peak.glm.window", titleKey: "peak.glm.title" },
		"command-code": { windows: COMMAND_CODE_PEAK_WINDOWS, windowKey: "peak.cc.window", titleKey: "peak.cc.title" },
		"opencode-go": { windows: OPENCODE_GO_PEAK_WINDOWS, windowKey: "peak.go.window", titleKey: "peak.go.title" }
	};

	function isWorkday(index) {
		const day = ((index % 7) + 7) % 7;
		return day >= 1 && day <= 5;
	}

	/** The peak state at `nowMs` plus the time until the next state change. */
	function peakState(nowMs, windows) {
		const at = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
		const beijing = new Date(at + BEIJING_OFFSET_MS);
		const weekday = beijing.getUTCDay();
		const minuteOfDay = beijing.getUTCHours() * 60 + beijing.getUTCMinutes() + beijing.getUTCSeconds() / 60;
		if (isWorkday(weekday)) {
			for (const [start, end] of windows) {
				if (minuteOfDay >= start && minuteOfDay < end) {
					return { peak: true, untilNextChangeMs: Math.max(0, (end - minuteOfDay) * 60000) };
				}
			}
		}
		let untilMin = Infinity;
		for (let daysAhead = 0; daysAhead <= 7; daysAhead += 1) {
			if (!isWorkday(weekday + daysAhead)) continue;
			for (const [start] of windows) {
				const delta = daysAhead * 1440 + start - minuteOfDay;
				if (delta > 0 && delta < untilMin) untilMin = delta;
			}
		}
		return { peak: false, untilNextChangeMs: Math.max(0, (Number.isFinite(untilMin) ? untilMin : 0) * 60000) };
	}

	function beijingClock(nowMs) {
		const at = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
		const beijing = new Date(at + BEIJING_OFFSET_MS);
		const pad = (value) => String(value).padStart(2, "0");
		return pad(beijing.getUTCHours()) + ":" + pad(beijing.getUTCMinutes());
	}

	/** Relative time for peak tooltips, reusing the quota rows' wording. */
	function peakSpanText(ms) {
		const minutes = Math.max(1, Math.ceil((Number.isFinite(ms) ? ms : 0) / 60000));
		if (minutes < 60) return t("time.minutes", { n: minutes });
		const hours = Math.floor(minutes / 60);
		if (hours < 24) return t("time.hours", { n: hours, m: minutes % 60 });
		return t("time.days", { n: Math.floor(hours / 24), m: hours % 24 });
	}

	function peakTitle(providerId, nowMs) {
		const spec = PEAK_HINTS[providerId];
		if (!spec) return "";
		const info = peakState(nowMs, spec.windows);
		const state = t(info.peak ? "peak.ends" : "peak.starts", { time: peakSpanText(info.untilNextChangeMs) });
		return t(spec.titleKey, {
			window: t(spec.windowKey),
			clock: beijingClock(nowMs),
			state
		});
	}

	function peakChipText(providerId, nowMs) {
		const spec = PEAK_HINTS[providerId];
		if (!spec) return "";
		return t(peakState(nowMs, spec.windows).peak ? "peak.now" : "peak.off");
	}

	function peakIsNow(providerId, nowMs) {
		const spec = PEAK_HINTS[providerId];
		return spec ? peakState(nowMs, spec.windows).peak : false;
	}

	// ── window metric text and tooltips ───────────────────────────────
	function periodDay(value) {
		if (typeof value !== "string") return "";
		const at = Date.parse(value);
		return Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : "";
	}

	/** Top two models as "model share%" entries. */
	function modelsSummaryText(models) {
		const list = Array.isArray(models) ? models : [];
		const parts = [];
		for (const entry of list.slice(0, 2)) {
			if (!entry || typeof entry.model !== "string" || entry.model === "") continue;
			const share = formatRate(entry.share);
			parts.push(share === "" ? entry.model : entry.model + " " + share + "%");
		}
		if (parts.length === 0) return "";
		return t("window.models.text", { models: parts[0] })
			+ (parts.length > 1 ? "\n" + parts.slice(1).join("\n") : "");
	}

	/**
	 * The projected exhaustion date for a window ("" when there is none).
	 * OpenCode GO ships per-window projections (`meta.projections`); Command
	 * Code's legacy single monthly projection is still honored.
	 */
	function windowProjectionText(window, meta) {
		if (!window || !meta || typeof meta !== "object") return "";
		const perWindow = meta.projections && typeof meta.projections === "object"
			? meta.projections[window.key]
			: null;
		const legacy = window.key === "monthly" && meta.projection && typeof meta.projection === "object"
			? meta.projection
			: null;
		const projection = perWindow ?? legacy;
		const days = projection ? numberOf(projection.runsOutInDays) : null;
		if (days === null || days <= 0) return "";
		const when = new Date(Date.now() + days * 864e5);
		let date;
		try {
			date = when.toLocaleDateString(locale);
		} catch (error) {
			date = when.toISOString().slice(0, 10);
		}
		return t("window.projection.short", { date });
	}

	/** Tooltip for a token metric: count, period, split, cache, models, totals. */
	function monthlyTokensTitle(window, meta, tokensText) {
		let title = t("window.tokens.title") + ": " + tokensText;
		if (!window || window.key !== "monthly" || !meta || typeof meta !== "object") return title;
		const period = meta.period && typeof meta.period === "object" ? meta.period : null;
		const periodStart = period === null ? "" : periodDay(period.start);
		const periodEnd = period === null ? "" : periodDay(period.end);
		if (periodStart !== "" && periodEnd !== "") {
			title += "\n" + t("window.period.text", { start: periodStart, end: periodEnd });
		}
		const workspace = meta.opencodeUsage && typeof meta.opencodeUsage === "object"
			&& typeof meta.opencodeUsage.orgName === "string"
			? meta.opencodeUsage.orgName.trim()
			: "";
		if (workspace !== "") title += "\n" + t("window.source.workspace", { name: workspace });
		const totals = meta.totals && typeof meta.totals === "object" ? meta.totals : null;
		if (totals !== null) {
			const tokensIn = numberOf(totals.tokensIn);
			const tokensOut = numberOf(totals.tokensOut);
			if (tokensIn !== null && tokensOut !== null) {
				const cached = numberOf(totals.tokensCached);
				const cachedText = cached !== null && cached > 0 ? formatCompact(cached) : "";
				title += "\n" + t(cachedText === "" ? "window.tokens.breakdown" : "window.tokens.breakdown.cached", {
					in: formatCompact(tokensIn),
					out: formatCompact(tokensOut),
					...(cachedText === "" ? {} : { cached: cachedText })
				});
			}
			const cacheHit = formatRate(totals.cacheHitRate);
			if (cacheHit !== "") title += "\n" + t("window.tokens.cacheHit", { rate: cacheHit });
			const models = modelsSummaryText(meta.models);
			if (models !== "") title += "\n" + models;
			const monthly = meta.monthly && typeof meta.monthly === "object" ? meta.monthly : null;
			const remaining = monthly !== null ? formatCreditValue(monthly.remaining) : "";
			const cap = monthly !== null ? formatCreditValue(monthly.cap) : "";
			if (remaining !== "" && cap !== "") {
				title += "\n" + t("window.credits.remaining", { remaining, cap });
			}
			const requests = numberOf(totals.requests);
			if (requests !== null) {
				const successRate = formatRate(totals.successRate);
				title += "\n" + (successRate === ""
					? t("window.tokens.requests", { requests: formatCompact(requests) })
					: t("window.totals.text", { requests: formatCompact(requests), rate: successRate }));
			}
		}
		return title;
	}

	/** Tooltip for a used/cap metric: absolute remainder and MCP tool split. */
	function usageMetricTitle(window, usageText) {
		if (usageText === "") return "";
		const baseKey = window.key === "copilot-budget" ? "window.copilot-budget" : window.unit === "credits"
			? "window.credits.title"
			: window.unit === "requests" ? "window.requests.title" : window.key === "mcp" ? "window.calls.title" : "window.usage.title";
		const base = t(baseKey) + ": " + usageText;
		const extras = [];
		if (["credits", "requests"].includes(window.unit)) {
			const remaining = formatCreditValue(window.remaining);
			if (remaining !== "") extras.push(t("window.credits.left", { remaining }));
		}
		if (Array.isArray(window.details)) {
			for (const entry of window.details.slice(0, 4)) {
				if (!entry || typeof entry.name !== "string" || entry.name === "") continue;
				extras.push(t("window.mcp.detail", { name: entry.name, usage: formatCompact(entry.usage) }));
			}
		}
		return extras.length === 0 ? base : base + "\n" + extras.join("\n");
	}

	// ── GLM usage stats ───────────────────────────────────────────────
	function glmStatsTokenText(meta) {
		const usage = meta && typeof meta === "object" && meta.usage && typeof meta.usage === "object" ? meta.usage : null;
		if (usage === null) return "";
		const total = numberOf(usage.totalTokens);
		return total !== null && total > 0 ? formatCompact(total) : "";
	}

	function glmStatsTip(meta) {
		const usage = meta && typeof meta === "object" && meta.usage && typeof meta.usage === "object" ? meta.usage : null;
		if (usage === null) return "";
		const tokenText = glmStatsTokenText(meta);
		if (tokenText === "") return "";
		const days = numberOf(usage.rangeDays) ?? 7;
		// The stats cover the running subscription period; the seven-day wording
		// only survives when the subscription could not be read.
		const rangeStart = typeof usage.rangeStart === "string" ? usage.rangeStart : "";
		const rangeEnd = typeof usage.rangeEnd === "string" ? usage.rangeEnd : "";
		const partial = usage.periodPartial === true;
		const rangeText = rangeStart !== "" && rangeEnd !== ""
			? t(partial ? "glm.stats.periodPartial" : "glm.stats.period", partial ? { days } : { start: rangeStart, end: rangeEnd })
			: t("glm.stats.range", { days });
		const lines = [rangeText];
		lines.push(t("window.tokens.title") + ": " + tokenText);
		const totals = usage.totals && typeof usage.totals === "object" ? usage.totals : null;
		const tokensIn = totals ? numberOf(totals.tokensIn) : null;
		const tokensOut = totals ? numberOf(totals.tokensOut) : null;
		if (tokensIn !== null && tokensOut !== null) {
			const cached = numberOf(totals.tokensCached);
			const cachedText = cached !== null && cached > 0 ? formatCompact(cached) : "";
			lines.push(t(cachedText === "" ? "window.tokens.breakdown" : "window.tokens.breakdown.cached", {
				in: formatCompact(tokensIn),
				out: formatCompact(tokensOut),
				...(cachedText === "" ? {} : { cached: cachedText })
			}));
		}
		const cacheHit = formatRate(usage.cacheHitRate);
		if (cacheHit !== "") lines.push(t("window.tokens.cacheHit", { rate: cacheHit }));
		const offPeak = formatRate(usage.offPeakUsageRate);
		if (offPeak !== "") lines.push(t("glm.stats.offPeakDetail", { rate: offPeak }));
		const models = modelsSummaryText(usage.models);
		if (models !== "") lines.push(models);
		return lines.join("\n");
	}

	// ── plan, account, region and balance labels ──────────────────────
	function accountNameOf(provider) {
		const account = provider && provider.account;
		const name = account && (account.name || account.id || account.ref);
		return typeof name === "string" ? name.trim() : "";
	}

	function planNameOf(provider) {
		const plan = provider && provider.plan;
		if (typeof plan === "string") return plan.trim();
		if (plan && typeof plan === "object") {
			const name = plan.name || plan.label || plan.tier || plan.plan;
			if (typeof name === "string") return name.trim();
		}
		return "";
	}

	/** Plan badge tooltip: raw plan name plus subscription product/cycle/renewal. */
	function planTooltip(provider, planName) {
		const subscription = provider && provider.meta && typeof provider.meta === "object"
			&& provider.meta.subscription && typeof provider.meta.subscription === "object"
			? provider.meta.subscription
			: null;
		if (subscription === null) return planName;
		const parts = [];
		if (typeof subscription.productName === "string" && subscription.productName.trim() !== "") {
			parts.push(subscription.productName.trim());
		}
		const cycle = typeof subscription.billingCycle === "string" ? subscription.billingCycle.trim().toLowerCase() : "";
		if (cycle === "monthly") parts.push(t("plan.monthly"));
		else if (cycle === "yearly" || cycle === "annual") parts.push(t("plan.yearly"));
		else if (cycle !== "") parts.push(cycle);
		if (typeof subscription.nextRenewTime === "string" && subscription.nextRenewTime.length >= 10) {
			parts.push(t("plan.renews", { date: subscription.nextRenewTime.slice(0, 10) }));
		}
		return parts.length === 0 ? planName : planName + " · " + parts.join(" · ");
	}

	/**
	 * The vendors that sell one plan on two hosts and the short name their
	 * version tooltip starts with.
	 */
	const REGION_PROVIDER_LABELS = { glm: "GLM", kimi: "Kimi", minimax: "MiniMax" };
	/** The version kinds each vendor's adapter may report in `meta.regionKind`. */
	const REGION_PROVIDER_KINDS = {
		glm: ["zai", "bigmodel", "custom"],
		kimi: ["intl", "cn", "custom"],
		minimax: ["intl", "cn", "custom"]
	};

	/** Plan version the card answered from ("zai" | "bigmodel" | "cn" | "intl" | "custom" | ""), "" for a single-host provider. */
	function providerRegionKind(provider) {
		if (!provider || !Object.prototype.hasOwnProperty.call(REGION_PROVIDER_LABELS, provider.id)) return "";
		const meta = provider.meta && typeof provider.meta === "object" ? provider.meta : {};
		// Only this vendor's own kinds: another vendor's version never reaches the card.
		if (REGION_PROVIDER_KINDS[provider.id].indexOf(meta.regionKind) >= 0) return meta.regionKind;
		if (provider.id !== "glm") return "";
		const base = typeof meta.region === "string" ? meta.region.replace(/\/+$/, "") : "";
		if (base === "https://api.z.ai") return "zai";
		if (base === "https://open.bigmodel.cn") return "bigmodel";
		return base === "" ? "" : "custom";
	}

	function providerRegionBase(provider) {
		const meta = provider && provider.meta && typeof provider.meta === "object" ? provider.meta : {};
		return typeof meta.region === "string" ? meta.region : "";
	}

	function providerRegionLabel(provider) {
		const kind = providerRegionKind(provider);
		if (kind === "") return "";
		const region = t("region." + kind);
		const base = providerRegionBase(provider);
		if (base === "") return region;
		return t("widget.region.title", { provider: REGION_PROVIDER_LABELS[provider.id], region, base });
	}

	function balanceTextOf(balance) {
		return balance && numberOf(balance.amount) !== null ? formatMoney(balance.amount, balance.currency) : "";
	}

	// Wallet APIs may omit individual components. Do not invent a zero for
	// an unavailable field, or count credit and frozen funds as cash.
	function walletBreakdown(balance) {
		const details = balance.details || {};
		return ["toppedUp", "granted", "frozen", "creditAvailable", "creditLimit"]
			.filter(name => Number.isFinite(details[name]))
			.map(name => t("balance.wallet." + name, { amount: formatMoney(details[name], balance.currency) }))
			.join(" · ");
	}

	function balanceTitleOf(provider, balance, delta) {
		const text = balanceTextOf(balance);
		if (delta) {
			return t("balance.delta.title", {
				from: formatMoney(delta.from, delta.currency),
				to: formatMoney(delta.to, delta.currency)
			});
		}
		const parts = balance && balance.details && typeof balance.details === "object" ? balance.details : null;
		const details = /^(xiaomi|moonshot|minimax|glm)(?:_|:|$)/.test(provider?.id) ? walletBreakdown(balance)
			: parts !== null && numberOf(parts.purchased) !== null
			? t("balance.details.extra", {
				purchased: formatMoney(parts.purchased, balance.currency),
				free: formatMoney(numberOf(parts.free) ?? 0, balance.currency)
			})
			: parts !== null && (numberOf(parts.toppedUp) !== null || numberOf(parts.granted) !== null)
				? t("balance.deepseek.split", {
					toppedUp: formatMoney(numberOf(parts.toppedUp) ?? 0, balance.currency),
					granted: formatMoney(numberOf(parts.granted) ?? 0, balance.currency)
				})
				: "";
		const source = balance && typeof balance.source === "string" ? balance.source : "";
		const titleKey = provider && (provider.id === "deepseek" || provider.meta?.balanceOnly) ? "balance.deepseek.title" : "balance.title";
		return t(titleKey, { amount: text, source }) + (details === "" ? "" : " · " + details);
	}

	/** Snapshot the current balances keyed by provider id. */
	function balancesFromProviders(providers) {
		const out = {};
		for (const provider of providers || []) {
			const balance = provider && provider.balance;
			if (!balance || numberOf(balance.amount) === null) continue;
			out[provider.id] = {
				amount: balance.amount,
				currency: typeof balance.currency === "string" && balance.currency.length > 0 ? balance.currency : "USD"
			};
		}
		return out;
	}

	/** Compare two balance snapshots and return only providers whose balance changed. */
	function balanceDeltasBetween(previous, providers) {
		const out = {};
		for (const provider of providers || []) {
			const balance = provider && provider.balance;
			const before = previous && previous[provider.id];
			if (!balance || numberOf(balance.amount) === null) continue;
			if (!before || numberOf(before.amount) === null) continue;
			const currency = typeof balance.currency === "string" && balance.currency.length > 0 ? balance.currency : "USD";
			if (currency !== before.currency) continue;
			const amount = Math.round((balance.amount - before.amount) * 100) / 100;
			if (Math.abs(amount) < 0.005) continue;
			out[provider.id] = { amount, currency, from: before.amount, to: balance.amount };
		}
		return out;
	}

	// ── collapse state ────────────────────────────────────────────────
	const COLLAPSED_KEY = "dsh-provider-usage.desktop.collapsed";

	function collapsedProviders() {
		if (state.collapsed !== null) return state.collapsed;
		const set = new Set();
		try {
			if (typeof localStorage !== "undefined" && localStorage !== null) {
				const raw = localStorage.getItem(COLLAPSED_KEY);
				const list = raw ? JSON.parse(raw) : [];
				if (Array.isArray(list)) {
					for (const id of list) {
						if (typeof id === "string" && Object.prototype.hasOwnProperty.call(PROVIDER_INDEX, id)) set.add(id);
					}
				}
			}
		} catch (error) {
			// A disabled or full storage loses only the remembered state.
		}
		state.collapsed = set;
		return set;
	}

	function storeCollapsedProviders(set) {
		state.collapsed = set;
		try {
			if (typeof localStorage !== "undefined" && localStorage !== null) {
				localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...set]));
			}
		} catch (error) {
			// Remembering the fold is a convenience, not a requirement.
		}
	}

	function toggleProviderCollapsed(id) {
		const next = new Set(collapsedProviders());
		if (next.has(id)) next.delete(id);
		else next.add(id);
		storeCollapsedProviders(next);
		return next.has(id);
	}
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

	/**
	 * Natural height of the panel content, independent of the current window
	 * height. In manual-size mode the panel is pinned to 100vh and the provider
	 * list scrolls, so measure with the panel height auto and the list at its
	 * content height, then restore every inline style before paint.
	 */
	function measureContentHeight() {
		const manual = document.documentElement.classList.contains("manual-size");
		const panelHeight = PANEL.style.height;
		const panelMaxHeight = PANEL.style.maxHeight;
		const providersFlex = PROVIDERS_EL.style.flex;
		const providersMinHeight = PROVIDERS_EL.style.minHeight;
		const providersOverflow = PROVIDERS_EL.style.overflowY;
		const scrollTop = PROVIDERS_EL.scrollTop;
		if (manual) {
			PANEL.style.height = "auto";
			PANEL.style.maxHeight = "none";
			PROVIDERS_EL.style.flex = "0 0 auto";
			PROVIDERS_EL.style.minHeight = "auto";
			PROVIDERS_EL.style.overflowY = "visible";
		} else {
			PANEL.style.maxHeight = "none";
		}
		const height = Math.ceil(PANEL.getBoundingClientRect().height);
		PANEL.style.height = panelHeight;
		PANEL.style.maxHeight = panelMaxHeight;
		PROVIDERS_EL.style.flex = providersFlex;
		PROVIDERS_EL.style.minHeight = providersMinHeight;
		PROVIDERS_EL.style.overflowY = providersOverflow;
		if (manual) PROVIDERS_EL.scrollTop = scrollTop;
		return height;
	}

	function nativePostHeight() {
		if (!NATIVE) return;
		// Measure synchronously instead of waiting for requestAnimationFrame.
		// The panel can load while its window is still hidden (login, locked
		// screen, another Space); WebKit throttles rAF there, and a dropped
		// frame would leave the native window stuck at its initial height.
		const height = measureContentHeight();
		if (!height) return;
		if (document.documentElement.classList.contains("manual-size")) {
			// A fixed-size window still needs the content height so the native
			// drag can stop at the fully visible content instead of the screen
			// edge. This does not resize the window.
			if (Math.abs(height - lastContentHeight) < 1) return;
			lastContentHeight = height;
			nativePost({ type: "content-height", height: height });
			return;
		}
		if (Math.abs(height - lastHeight) < 1) return;
		lastHeight = height;
		lastContentHeight = height;
		nativePost({ type: "resize", height: height });
	}

	function setDot(className) {
		STATUS_DOT.className = "status-dot" + (className ? " " + className : "");
	}

	function needsCredential(row) {
		return row.status === "error" && row.code === "no-credential" && !row.lastGoodAt && !row.balance
			&& !["read-failed", "invalid-response", "service-unavailable"].includes(row.fallback?.reason);
	}

	function summarize() {
		const usage = state.usage;
		const enabled = usage && Array.isArray(usage.enabled) ? usage.enabled : [];
		const all = usage && Array.isArray(usage.providers) ? usage.providers : [];
		const providers = state.showUnconfigured ? all : all.filter(row => !needsCredential(row));
		const failed = providers.filter((provider) => provider.status === "error").length;
		// provider.fallback marks a source fallback (usage service -> built-in
		// HTTP), not old data: a healthy read can carry it, so only servedStale
		// may light the cached state.
		const stale = Boolean(usage && usage.servedStale) || providers.some((provider) => provider.servedStale);
		return { missing: all.length - providers.length, enabled: enabled, providers: providers, failed: failed, stale: stale };
	}

	function renderStatus() {
		const usage = state.usage;
		const summary = summarize();
		let dot = "";
		let line = t("status.loading");

		if (state.unauthorized) {
			dot = "is-err";
			line = t("status.unauthorized");
		} else if (state.refreshing) {
			dot = "is-load";
			line = usage ? t("status.refreshing") : t("status.loading");
		} else if (state.fetchError) {
			dot = usage ? "is-warn" : "is-err";
			line = usage ? t("status.offline") : t("status.failed");
		} else if (usage) {
			if (!summary.enabled.length) {
				line = t("status.noProviders");
			} else if (summary.missing && !summary.providers.length) {
				line = t("setup.start");
			} else if (!summary.providers.length || summary.failed >= summary.providers.length) {
				dot = "is-err";
				line = t("status.failed");
			} else if (summary.failed > 0) {
				dot = "is-warn";
				line = t("status.partial", { ok: summary.providers.length - summary.failed, total: summary.providers.length });
			} else if (summary.stale) {
				dot = "is-warn";
				line = t("status.cached");
			} else {
				dot = "is-ok";
				line = t("status.allGood", { count: summary.enabled.length - summary.missing });
			}
		}

		setDot(dot);
		STATUS_LINE.textContent = line;
		STATUS_LINE.title = line;
		// fetchedAt is stamped on every poll; dataFetchedAt is when the numbers
		// on screen were actually read, so a cached answer keeps its own age.
		const renderedAt = usage ? (usage.dataFetchedAt || usage.fetchedAt) : null;
		UPDATED_EL.textContent = renderedAt ? t("status.updated", { time: formatUpdated(renderedAt) }) : "—";
		STALE_BADGE.hidden = !(usage && (summary.stale || state.fetchError));
		if (EXPECTED_LEGEND) EXPECTED_LEGEND.hidden = !summary.providers.some((provider) => {
			const windows = Array.isArray(provider.windows) ? provider.windows : [];
			return windows.some((window) => numberOf(window.percent) !== null && expectedRemainingFraction(window) !== null);
		});
		REFRESH_BUTTON.classList.toggle("spinning", state.refreshing);
		REFRESH_BUTTON.setAttribute("aria-busy", state.refreshing ? "true" : "false");
		nativePostHeight();
	}

	function providerChip(provider) {
		const stale = Boolean(provider.servedStale);
		const failed = provider.status === "error";
		const exceeded = (Array.isArray(provider.windows) ? provider.windows : []).some((window) => {
			return window.status === "exceeded" || numberOf(window.percent) >= 100;
		});
		if (stale) return el("span", "provider-chip is-stale", t("chip.cached"));
		if (failed) return el("span", "provider-chip is-error", t("chip.error"));
		if (exceeded) return el("span", "provider-chip is-error", t("chip.exceeded"));
		return null;
	}

	/**
	 * The second header line: plan name, account and, for a vendor that sells
	 * one plan on two hosts (GLM, Kimi Code, MiniMax), the version that
	 * answered. Each part carries its own instant tooltip (subscription
	 * product/cycle/renewal, active account, host URL).
	 *
	 * The first part stands alone and the rest sit in one group: the stylesheet
	 * lets a line too long for the card give way at the plan first and only
	 * then at the account, so the version at the end is never cut off.
	 */
	function providerMetaLine(provider) {
		const parts = [];
		const plan = planNameOf(provider);
		if (plan !== "") parts.push({ text: plan, tip: planTooltip(provider, plan) });
		const account = accountNameOf(provider);
		if (account !== "") parts.push({ text: account, tip: t("widget.account.title", { name: account }) });
		const region = providerRegionKind(provider);
		if (region !== "") parts.push({ text: t("region." + region), tip: providerRegionLabel(provider) });
		if (parts.length === 0) return null;
		const line = el("p", "provider-meta");
		line.appendChild(attachTip(el("span", "provider-meta-part", parts[0].text), parts[0].tip));
		if (parts.length === 1) return line;
		const rest = el("span", "provider-meta-rest");
		for (let index = 1; index < parts.length; index += 1) {
			rest.appendChild(el("span", "provider-meta-sep", " · "));
			rest.appendChild(attachTip(el("span", "provider-meta-part", parts[index].text), parts[index].tip));
		}
		line.appendChild(rest);
		return line;
	}

	function windowLabel(window) {
		const key = window.labelKey || (window.key ? "window." + window.key : "window.other");
		const label = t(key);
		const base = label === key ? t("window.other") : label;
		return typeof window.note === "string" && window.note.length > 0 ? base + " · " + window.note : base;
	}

	/**
	 * The metric beside a window label: the absolute used/cap pair, with the
	 * plan-credit remainder and per-tool MCP calls in its tooltip. Token totals
	 * are a summary line at the bottom of the card (like GLM's seven-day total),
	 * not a per-row metric.
	 */
	function windowMetric(window) {
		const pair = formatUsagePair(window);
		if (pair !== "") {
			return attachTip(el("span", "window-metric", pair), usageMetricTitle(window, pair));
		}
		return null;
	}

	function renderWindows(windows, provider) {
		const meta = provider && provider.meta && typeof provider.meta === "object" ? provider.meta : null;
		const wrap = el("div", "provider-windows");
		for (const window of windows) {
			const percent = numberOf(window.percent);
			const row = el("div", "window-row");
			const label = el("span", "window-label");
			label.appendChild(el("span", "window-label-name", windowLabel(window)));
			const metric = windowMetric(window);
			if (metric) label.appendChild(metric);
			const projection = windowProjectionText(window, meta);
			if (projection !== "") {
				label.appendChild(attachTip(
					el("span", "window-projection", projection),
					t("window.projection.title")
				));
			}
			row.appendChild(label);

			// The countdown and percentage share one right-aligned line, time
			// first. Keeping them on the label line saves the extra line the
			// standalone countdown row used to take.
			const reset = resetLabel(window.resetsAt);
			let slotText = reset;
			if (slotText === "" && typeof window.hintKey === "string" && window.hintKey !== "") {
				const hint = t(window.hintKey);
				if (hint !== window.hintKey) slotText = hint;
			}
			const value = el("span", "window-value");
			const resetNode = el("span", "window-reset", slotText);
			if (reset !== "") resetNode.title = resetTitle(window.resetsAt);
			value.appendChild(resetNode);
			value.appendChild(el("b", null, formatPercent(percent)));
			if (percent !== null && window.status && window.status !== "ok") {
				const status = statusText(window.status);
				if (status !== "") {
					value.appendChild(el("span", "window-status" + (window.status === "rate-limited" ? " is-rate-limited" : ""), status));
				}
			}
			row.appendChild(value);

			// Bars span both columns; they are never shortened by the time text.
			const bars = el("div", "window-bars");
			const progress = document.createElement("progress");
			progress.max = 100;
			progress.value = percent === null ? 0 : Math.max(0, Math.min(100, percent));
			if (percent !== null && percent > 0) progress.classList.add("has-usage");
			const actualTitle = t("window.actual.title", { actual: formatPercent(percent) });
			progress.title = actualTitle;
			progress.setAttribute("aria-label", actualTitle);
			if (percent === null) {
				row.classList.add("is-empty");
			} else if (window.status === "exceeded" || percent >= 90) {
				row.classList.add("is-danger");
			} else if (percent >= 70) {
				row.classList.add("is-warn");
			}
			const track = el("div", "window-track");
			track.appendChild(progress);
			bars.appendChild(track);
			const expectedRemaining = percent === null ? null : expectedRemainingFraction(window);
			if (expectedRemaining !== null) {
				const title = expectedTitle(expectedRemaining);
				const expectedTrack = el("div", "window-track is-expected");
				expectedTrack.title = title;
				expectedTrack.setAttribute("role", "progressbar");
				expectedTrack.setAttribute("aria-label", title);
				expectedTrack.setAttribute("aria-valuemin", "0");
				expectedTrack.setAttribute("aria-valuemax", "100");
				expectedTrack.setAttribute("aria-valuenow", String(Math.round(expectedRemaining * 100)));
				const elapsedPart = el("span", "window-track-elapsed");
				elapsedPart.style.width = ((1 - expectedRemaining) * 100) + "%";
				const remainingPart = el("span", "window-track-remaining");
				remainingPart.style.width = (expectedRemaining * 100) + "%";
				expectedTrack.appendChild(elapsedPart);
				expectedTrack.appendChild(remainingPart);
				bars.appendChild(expectedTrack);
			}
			row.appendChild(bars);
			wrap.appendChild(row);
		}
		return wrap;
	}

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
			const setupTitle = t(provider.id === "deepseek" ? "balance.deepseek.setup.title" : "balance.setup.title");
			const reason = typeof meta.balanceError === "string" && meta.balanceError !== ""
				? setupTitle + " · " + meta.balanceError
				: setupTitle;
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

	/**
	 * One-line balance summary for a provider without quota windows
	 * (DeepSeek): the top-up/granted split, or the vendor's "balance too low"
	 * flag. Null when there is nothing to add.
	 */
	function providerBalanceNote(provider) {
		const balance = provider && provider.balance && typeof provider.balance === "object" ? provider.balance : null;
		if (balance === null) return null;
		const details = balance.details && typeof balance.details === "object" ? balance.details : null;
		if (/^(xiaomi|moonshot|minimax|glm)(?:_|:|$)/.test(provider.id)) {
			const summary = details?.available === false ? t("balance.wallet.unavailable") : walletBreakdown(balance);
			return el("p", "provider-meta", summary || t("extra.balance") + " · " + formatMoney(balance.amount, balance.currency));
		}
		if (details === null && provider.meta?.balanceOnly) return el("p", "provider-meta", t("extra.balance") + " · " + formatMoney(balance.amount, balance.currency));
		if (details === null) return null;
		if (details.available === false) return el("p", "provider-meta", t("balance.deepseek.unavailable"));
		if (typeof details.toppedUp === "number" || typeof details.granted === "number") {
			return el("p", "provider-meta", t("balance.deepseek.split", {
				toppedUp: formatMoney(typeof details.toppedUp === "number" ? details.toppedUp : 0, balance.currency),
				granted: formatMoney(typeof details.granted === "number" ? details.granted : 0, balance.currency)
			}));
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
	 * Bottom token summary, shared by every provider that reports a total. GLM's
	 * seven-day total wins when present; otherwise OpenCode GO / Command Code use
	 * the monthly window's `tokensUsed`. The line matches GLM's existing bottom
	 * summary and carries the same detailed tooltip as the old in-row metric.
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
	//
	// `resetCards.auto` is the automatic-use schedule's own view. A card
	// waiting to be spent replaces the expiry date with its countdown, the
	// cards spent that way today are counted at the end — which keeps the line
	// for a day after the last card is gone, as does a recent failure — and the
	// tooltip states the rule, the last use and the last failure. It carries
	// absolute times only, so the panel's poll never changes the snapshot's bytes.
	function renderResetCards(provider) {
		const meta = provider && typeof provider.meta === "object" && provider.meta !== null ? provider.meta : null;
		const cards = meta && typeof meta.resetCards === "object" && meta.resetCards !== null ? meta.resetCards : null;
		if (!cards) return null;
		const auto = cards.auto && typeof cards.auto === "object" ? cards.auto : null;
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
		const used = auto && auto.used && typeof auto.used === "object"
			&& numberOf(auto.used.count) !== null && auto.used.count > 0 ? auto.used : null;
		const failure = auto && auto.error && typeof auto.error === "object" && typeof auto.error.message === "string"
			? auto.error
			: null;
		// A recent failure keeps the line on its own: a card that expired while
		// the schedule kept failing must not vanish without a trace.
		if (!total && !used && !failure) return null;
		const parts = [];
		for (const group of groups) {
			if (group.cards.length) parts.push(t("glm.reset.count", { type: group.type, count: group.cards.length }));
		}
		// The card inside its lead is the next one spent: its countdown stands
		// where the expiry date was.
		const next = auto && auto.enabled === true && auto.next && typeof auto.next === "object" ? auto.next : null;
		const countdown = next ? cardCountdown(next.expireAt) : "";
		if (countdown) parts.push(t("glm.reset.autoIn", { time: countdown }));
		else if (earliest) parts.push(t("glm.reset.expires", { date: earliest.slice(0, 10) }));
		if (used) parts.push(t("glm.reset.autoUsed", { n: used.count }));
		if (failure) parts.push(t("glm.reset.autoFailedShort"));
		const line = el("p", "provider-resets", t("glm.reset.label") + " " + parts.join(" · "));
		const tip = [t("glm.reset.title")];
		for (const group of groups) {
			for (const card of group.cards) {
				const grantType = typeof card.grantType === "string" ? card.grantType.trim() : "";
				const detail = grantType
					? t("glm.reset.card", { type: group.type, grantType: grantType, expireTime: card.expireTime })
					: t("glm.reset.cardPlain", { type: group.type, expireTime: card.expireTime });
				tip.push(next && card.recordId === next.recordId ? detail + " · " + t("glm.reset.autoMark") : detail);
			}
		}
		if (auto) {
			// Only a lead this build knows is named; another version's value
			// would otherwise print its raw key.
			if (auto.enabled !== true) tip.push(t("glm.reset.autoOff"));
			else if (AUTO_REDEEM_VALUES.indexOf(auto.before) >= 0) tip.push(t("glm.reset.autoPolicy", { lead: t("glm.reset.lead." + auto.before) }));
		}
		if (used && used.last && typeof used.last === "object") {
			tip.push(t("glm.reset.autoUsedAt", {
				time: formatDateTime(used.last.at),
				type: t(used.last.kind === "week" ? "glm.reset.week" : "glm.reset.fiveHour")
			}));
		}
		if (failure) tip.push(t("glm.reset.autoFailed", { time: formatDateTime(failure.at), message: failure.message }));
		tip.push(t("glm.reset.note"));
		return attachTip(line, tip.join("\n"));
	}

	/** The GLM card's last automatic use from a usage payload, or null. */
	function lastAutoRedeemUse(usage) {
		const providers = usage && Array.isArray(usage.providers) ? usage.providers : [];
		const glm = providers.find((provider) => provider && provider.id === "glm");
		const meta = glm && typeof glm.meta === "object" && glm.meta !== null ? glm.meta : null;
		const cards = meta && typeof meta.resetCards === "object" && meta.resetCards !== null ? meta.resetCards : null;
		const auto = cards && cards.auto && typeof cards.auto === "object" ? cards.auto : null;
		const last = auto && auto.used && typeof auto.used === "object" && typeof auto.used.last === "object" && auto.used.last !== null
			? auto.used.last
			: null;
		return last && numberOf(last.at) !== null ? last : null;
	}

	/**
	 * A reset card the schedule spent while this panel was open deserves a
	 * word: the line under the GLM card only changes for someone looking at
	 * it. Only a use newer than the previous snapshot is news. The first
	 * snapshot of a page session is the baseline, and so is an older use that
	 * only shows up now — after the GLM card was switched off for a while, or
	 * while the server answered without the journal.
	 */
	function noteAutoRedeemUse(usage) {
		const last = lastAutoRedeemUse(usage);
		const stamp = last ? last.at : null;
		const seen = state.autoRedeemSeen;
		const seenAt = state.autoRedeemSeenAt;
		state.autoRedeemSeen = stamp;
		state.autoRedeemSeenAt = Date.now();
		if (seen === undefined || stamp === null || stamp === seen) return;
		if (!(stamp > seenAt)) return;
		showToast(t("glm.reset.autoUsedToast", {
			type: t(last.kind === "week" ? "glm.reset.week" : "glm.reset.fiveHour")
		}));
	}
	// A billing total without a reported limit has no percentage or reset
	// estimate. Preserve zero and fractional usage in the collapsed header.
	function usageOnlySummary(provider) {
		const meta = provider.meta;
		if (provider.status !== "ok" || !meta?.usageOnly || !Number.isFinite(meta.used) || meta.used < 0
			|| !["credits", "requests"].includes(meta.unit) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(meta.period)) return null;
		const used = panelFormatter("usageOnly", () => new Intl.NumberFormat(locale, { maximumFractionDigits: 12 })).format(meta.used);
		const unit = lang === "en" && meta.used === 1 ? meta.unit.slice(0, -1) : meta.unit;
		return { amount: t("usageOnly." + unit, { used }), period: t("usageOnly.period", { period: meta.period }) };
	}

	function createProviderCard(provider, deltas) {
		const info = PROVIDER_INDEX[provider.id] || { name: provider.name || provider.id, short: provider.short || String(provider.id).slice(0, 3).toUpperCase(), order: 99 };
		const alias = state.config?.accountAliases?.[provider.id];
		const name = alias ? info.name + " · " + alias : info.name;
		const card = el("article", "provider provider-" + provider.id);
		const collapsed = collapsedProviders().has(provider.id);
		if (collapsed) card.classList.add("is-collapsed");

		// The logo, header and balance controls are siblings: a link or a
		// role="button" tooltip must never nest inside the header button. The
		// logo keeps its own collapse listener so it stays part of the click
		// target while sitting in the grid column beside both text lines.
		const top = el("div", "provider-top");
		// A provider that is not usable right now (error, disabled, unknown) is
		// greyed out while keeping the same shape; partial failures still read ok.
		// A real button, so the collapse control is reachable and operable from
		// the keyboard as well as the pointer.
		const badge = el("button", "provider-badge", info.short);
		badge.type = "button";
		badge.setAttribute("aria-label", String(name || provider.id || ""));
		if (provider.status !== "ok") badge.classList.add("is-muted");
		top.appendChild(badge);

		const head = el("div", "provider-head");
		head.setAttribute("role", "button");
		head.setAttribute("tabindex", "0");
		head.setAttribute("aria-expanded", collapsed ? "false" : "true");

		const title = el("div", "provider-title");
		title.appendChild(el("h2", null, name));
		head.appendChild(title);

		const chip = providerChip(provider);
		if (chip) head.appendChild(chip);

		const windows = Array.isArray(provider.windows) ? provider.windows : [];
		const percent = primaryPercent(provider);
		const usage = !windows.length && !provider.balance ? usageOnlySummary(provider) : null;
		if (usage) {
			head.appendChild(el("span", "provider-usage", usage.amount));
		} else if (percent !== null || windows.length > 0 || !provider.balance) {
			head.appendChild(el("span", "provider-pct", percent === null ? "—" : formatPercent(percent)));
		}
		top.appendChild(head);

		card.appendChild(top);

		// Plan/account/region and the balance badge share the second line, so
		// the header percentage and every window percentage end on the same
		// right edge. They stay visible when the card is folded, and their
		// tooltips are outside the collapse control.
		const sub = el("div", "provider-sub");
		const metaLine = providerMetaLine(provider);
		if (metaLine) sub.appendChild(metaLine);
		const side = createProviderSide(provider, deltas);
		if (side) sub.appendChild(side);
		if (sub.children.length > 0) top.appendChild(sub);

		const body = el("div", "provider-body");
		if (windows.length) {
			body.appendChild(renderWindows(windows, provider));
			const quota = windows.find(w => w.key?.startsWith("copilot-") && Number.isFinite(w.remaining));
			if (quota) body.appendChild(el("p", "provider-meta", t("window.credits.left", { remaining: formatCreditValue(quota.remaining) })));
		} else if (usage) {
			body.appendChild(el("p", "provider-meta provider-period", usage.period));
		} else if (provider.status !== "error") {
			const note = providerBalanceNote(provider);
			body.appendChild(note || el("p", "provider-meta", t("provider.noData")));
		}

		const stats = renderTokenStats(provider);
		if (stats) body.appendChild(stats);

		const resets = renderResetCards(provider);
		if (resets) body.appendChild(resets);

		const peak = renderPeak(provider);
		if (peak) body.appendChild(peak);

		if (provider.status === "error" || provider.error) {
			body.appendChild(createErrorBlock(provider));
		}
		card.appendChild(body);

		head.addEventListener("click", (event) => {
			const target = event && event.target;
			// Tooltips, links and buttons inside the header own their clicks.
			if (target && typeof target.closest === "function" && target.closest(".has-tip, button, a")) return;
			toggleProviderCard(card, head, provider.id);
		});
		head.addEventListener("keydown", (event) => {
			if (!event) return;
			if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
				if (typeof event.preventDefault === "function") event.preventDefault();
				toggleProviderCard(card, head, provider.id);
			}
		});
		// The logo sits outside the header button so it can span both text
		// lines; clicking it collapses the card exactly like the header.
		badge.addEventListener("click", () => toggleProviderCard(card, head, provider.id));
		return card;
	}

	function toggleProviderCard(card, head, providerId) {
		const collapsed = toggleProviderCollapsed(providerId);
		card.classList.toggle("is-collapsed", collapsed);
		head.setAttribute("aria-expanded", collapsed ? "false" : "true");
		nativePostHeight();
	}

	function rankProvider(id) {
		const order = providerOrder();
		const index = order.indexOf(id);
		if (index >= 0) return index;
		const meta = PROVIDER_INDEX[id];
		return 100 + (meta ? meta.order : 99);
	}

	function renderEmptyState() {
		hideTip();
		const box = el("div", "empty-state");
		box.appendChild(el("h2", null, t("empty.title")));
		box.appendChild(el("p", null, t("empty.body")));
		const button = el("button", "button button-primary", t("empty.action"));
		button.type = "button";
		button.addEventListener("click", openSettings);
		box.appendChild(button);
		PROVIDERS_EL.replaceChildren(box);
		nativePostHeight();
	}

	function renderErrorState(error) {
		hideTip();
		const box = el("div", "empty-state");
		box.appendChild(el("h2", null, t("status.failed")));
		box.appendChild(el("p", null, error && error.message ? error.message : t("status.offline")));
		// After a rejected token a retry cannot succeed until the page is
		// reopened from the app, so do not offer the button.
		if (!state.unauthorized) {
			const button = el("button", "button button-primary", t("provider.retry"));
			button.type = "button";
			button.addEventListener("click", () => {
				refreshUsage({ force: true, manual: true });
			});
			box.appendChild(button);
		}
		PROVIDERS_EL.replaceChildren(box);
		nativePostHeight();
	}
	function renderUsage() {
		if (!state.usage) return;
		// A re-render replaces the tooltip triggers; drop any popover attached to
		// a node that is about to be discarded instead of leaving stale text.
		hideTip();
		const usage = state.usage;
		const enabled = Array.isArray(usage.enabled) ? usage.enabled : [];
		const providers = Array.isArray(usage.providers) ? usage.providers.slice() : [];
		// Balance deltas are a one-shot flourish computed by the refresh loop;
		// consume them here so a settings edit or language switch cannot replay.
		const deltas = state.pendingDeltas;
		state.pendingDeltas = {};

		PROVIDERS_EL.replaceChildren();
		if (!enabled.length) {
			renderEmptyState();
			renderStatus();
			return;
		}

		providers.sort((a, b) => rankProvider(a.id) - rankProvider(b.id));
		if (!providers.length) {
			renderEmptyState();
			renderStatus();
			return;
		}

		const missing = providers.filter(needsCredential);
		for (const provider of providers) {
			if (!state.showUnconfigured && needsCredential(provider)) continue;
			PROVIDERS_EL.appendChild(createProviderCard(provider, deltas));
		}
		if (missing.length) {
			const controls = el("div", "setup-actions");
			const add = el("button", "button button-primary", t("setup.add"));
			add.type = "button";
			add.addEventListener("click", openSettings);
			const toggle = el("button", "button setup-toggle", state.showUnconfigured
				? t("setup.hide") : t("setup.show", { count: missing.length }));
			toggle.type = "button";
			toggle.setAttribute("aria-expanded", String(state.showUnconfigured));
			toggle.addEventListener("click", () => {
				state.showUnconfigured = !state.showUnconfigured;
				renderUsage();
				PROVIDERS_EL.querySelector?.(".setup-toggle")?.focus();
			});
			controls.appendChild(add);
			controls.appendChild(toggle);
			PROVIDERS_EL.appendChild(controls);
		}
		renderStatus();
	}

	function scheduleNext() {
		if (state.timer) clearTimeout(state.timer);
		state.timer = null;
		if (document.hidden || state.unauthorized) return;
		state.timer = setTimeout(() => {
			// Respect "Reuse results for": an unforced read is answered from the
			// collector cache while it is fresh and re-reads upstream once it
			// expires. The manual refresh button stays forced.
			refreshUsage({ force: false });
		}, refreshInterval());
	}
	// In-memory baseline only. A first observation, a cached response or a
	// missing window must never produce an alert. Native owns consent and copy.
	const alertBaselines = new Map();
	function noteQuotaTransitions(providers) {
		if (!NATIVE) return;
		for (const provider of providers) {
			if (!provider || provider.meta?.snapshotAt || provider.servedStale || provider.status !== "ok") continue;
			const id = provider.id;
			const account = JSON.stringify([provider.account?.ref, provider.account?.id, provider.plan]);
			function observe(metric, identity, low) {
				const key = id + "/" + metric;
				const previous = alertBaselines.get(key);
				alertBaselines.set(key, { account, identity, low });
				if (previous && previous.account === account && previous.identity === identity && previous.low !== low) {
					nativePost({ type: "quota-alert", provider: id, kind: metric + (low ? "-low" : "-ok") });
				}
			}
			const balance = provider.balance;
			if (!provider.meta?.balanceTransient && numberOf(balance?.amount) !== null) {
				observe("balance", balance.currency, balanceTone(balance) !== "");
			}
			const windows = Array.isArray(provider.windows) ? provider.windows : [];
			if (windows.length && windows.every((entry) => numberOf(entry?.percent) !== null)) {
				observe("quota", JSON.stringify(windows.map((entry) => entry.key).sort()),
					windows.some((entry) => entry.status === "exceeded" || numberOf(entry.percent) >= 90));
			}
		}
	}

	function refreshUsage(options) {
		const settings = options || {};
		const force = Boolean(settings.force);
		const manual = Boolean(settings.manual);
		// Without a valid token the server rejects every request: stop the retry
		// loop and let only an explicit user action try again.
		if (state.unauthorized && !manual) return Promise.resolve();

		if (state.inflight) {
			if (force && !state.inflightForce) {
				// A user-triggered refresh must not be swallowed by a background
				// request that is already on the wire: queue a forced refresh that
				// starts as soon as the current one settles, and hand the caller
				// its promise.
				if (state.rerun) return state.rerun.promise;
				let start;
				const promise = new Promise((resolve) => {
					start = resolve;
				});
				state.rerun = { force: true, manual, promise, start };
				state.refreshing = true;
				if (state.timer) clearTimeout(state.timer);
				state.timer = null;
				renderStatus();
				return promise;
			}
			return state.inflight;
		}

		state.inflightForce = force;
		state.refreshing = true;
		if (state.timer) clearTimeout(state.timer);
		state.timer = null;
		renderStatus();

		state.inflight = (async () => {
			try {
				const usage = await api(force ? "/api/usage?refresh=1" : "/api/usage");
				const providers = usage && Array.isArray(usage.providers) ? usage.providers : [];
				// Compare before replacing the snapshot: the renderer consumes the
				// deltas once and clears them, so they never replay on a re-render.
				state.pendingDeltas = balanceDeltasBetween(state.balances, providers);
				state.balances = balancesFromProviders(providers);
				state.usage = usage;
				state.fetchError = null;
				state.unauthorized = false;
				state.lastFetch = Date.now();
				noteAutoRedeemUse(usage);
				noteQuotaTransitions(providers);
				renderUsage();
			} catch (error) {
				state.fetchError = error;
				if (error && error.status === 401) {
					// Polling cannot recover from a rejected token; drop the
					// pending timer so no further automatic requests go out.
					state.unauthorized = true;
					if (state.timer) clearTimeout(state.timer);
					state.timer = null;
				}
				if (state.usage) {
					renderUsage();
					if (manual) showToast(state.unauthorized ? t("status.unauthorized") : t("status.offline"));
				} else {
					renderErrorState(error);
				}
			} finally {
				const rerun = state.rerun;
				state.rerun = null;
				state.refreshing = false;
				state.inflight = null;
				state.inflightForce = false;
				renderStatus();
				if (rerun) {
					const next = refreshUsage({ force: rerun.force, manual: rerun.manual });
					rerun.start(next);
				} else {
					scheduleNext();
				}
			}
		})();

		return state.inflight;
	}

	/**
	 * Keep the peak / off-peak chips honest between provider polls: the state
	 * changes on the Beijing clock, which a five-minute refresh interval could
	 * miss. The refresh loop re-renders the cards, but this only rewrites two
	 * text nodes, so it never disturbs a pinned tooltip or the scroll position.
	 */
	function startPeakTicker() {
		if (state.peakTimer !== null || typeof setInterval !== "function") return;
		state.peakTimer = setInterval(() => {
			if (!document.hidden) updatePeakHints();
		}, 30000);
	}

	function showToast(message) {
		if (!message) return;
		if (state.toastTimer) clearTimeout(state.toastTimer);
		TOAST.classList.remove("is-leaving");
		TOAST.textContent = message;
		TOAST.hidden = false;
		state.toastTimer = setTimeout(fadeOutToast, TOAST_HOLD_MS);
	}

	/** Starts the fade-out; the toast is hidden once it has played. */
	function fadeOutToast() {
		TOAST.classList.add("is-leaving");
		state.toastTimer = setTimeout(() => {
			TOAST.hidden = true;
			TOAST.classList.remove("is-leaving");
			state.toastTimer = null;
		}, TOAST_LEAVE_MS);
	}

	function setSettingsStatus(message, tone) {
		SETTINGS_STATUS.textContent = message || "";
		SETTINGS_STATUS.classList.toggle("is-ok", tone === true && Boolean(message));
	}

	function setSettingsBusy(busy) {
		SETTINGS_SAVE.disabled = busy;
		SETTINGS_CANCEL.disabled = busy;
		SETTINGS_SAVE.textContent = busy ? t("settings.saving") : t("settings.save");
	}

	function noteFor(enabled, ref) {
		if (!enabled) return t("provider.disabled");
		if (ref) return t("provider.usesKey", { ref: ref });
		return t("provider.usesStore");
	}

	function updateLaunchUI() {
		const launch = state.settings && state.settings.launchAtLogin;
		if (!launch) {
			LAUNCH_TOGGLE.checked = false;
			LAUNCH_TOGGLE.disabled = true;
			LAUNCH_NOTE.textContent = "";
			return;
		}
		LAUNCH_TOGGLE.checked = Boolean(launch.enabled);
		LAUNCH_TOGGLE.disabled = !launch.appInstalled || state.launchBusy;
		LAUNCH_NOTE.textContent = !launch.appInstalled
			? t("settings.launchUnavailable")
			: launch.enabled ? t("settings.launchEnabled") : t("settings.launchDisabled");
	}

	function selectValue(select, value) {
		const text = String(value);
		const exists = Array.prototype.some.call(select.options, (option) => option.value === text);
		if (!exists) {
			const option = document.createElement("option");
			option.value = text;
			option.textContent = formatDuration(value);
			select.appendChild(option);
		}
		select.value = text;
	}

	function buildSelects() {
		const fill = (select, values, isCache) => {
			select.replaceChildren();
			for (const value of values) {
				const option = document.createElement("option");
				option.value = String(value);
				option.textContent = isCache && Number(value) === 0 ? t("cache.off") : formatDuration(value);
				select.appendChild(option);
			}
		};

		const currentRefresh = state.config ? Number(state.config.refreshMs) : DEFAULT_REFRESH_MS;
		const refreshValues = REFRESH_VALUES.slice();
		if (Number.isFinite(currentRefresh) && refreshValues.indexOf(currentRefresh) < 0) refreshValues.push(currentRefresh);
		refreshValues.sort((a, b) => a - b);
		fill(REFRESH_SELECT, refreshValues, false);

		const currentCache = state.config ? Number(state.config.cacheMs) : 30000;
		const cacheValues = CACHE_VALUES.slice();
		if (Number.isFinite(currentCache) && cacheValues.indexOf(currentCache) < 0) cacheValues.push(currentCache);
		cacheValues.sort((a, b) => a - b);
		fill(CACHE_SELECT, cacheValues, true);

		LOCALE_SELECT.replaceChildren();
		for (const value of ["auto", "zh", "en"]) {
			const option = document.createElement("option");
			option.value = value;
			option.textContent = t("locale." + value);
			LOCALE_SELECT.appendChild(option);
		}

		// The leads are a closed set the server validates, so the select lists
		// exactly those and never a stray saved value.
		AUTO_REDEEM_BEFORE.replaceChildren();
		for (const value of AUTO_REDEEM_VALUES) {
			const option = document.createElement("option");
			option.value = value;
			option.textContent = t("glm.reset.lead." + value);
			AUTO_REDEEM_BEFORE.appendChild(option);
		}
	}

	/** The lead only matters while the switch is on and GLM itself is enabled. */
	function syncAutoRedeemControls() {
		AUTO_REDEEM_TOGGLE.disabled = state.config?.glmEnabled === false;
		AUTO_REDEEM_BEFORE.disabled = state.config?.glmEnabled === false || !AUTO_REDEEM_TOGGLE.checked;
	}

	function populateSettings() {
		if (!state.config) return;
		const config = state.config;

		selectValue(REFRESH_SELECT, config.refreshMs);
		selectValue(CACHE_SELECT, config.cacheMs);
		// A saved boolean opt-in is required before a card can be spent.
		AUTO_REDEEM_TOGGLE.checked = config.glmResetAutoUse === true;
		AUTO_REDEEM_BEFORE.value = AUTO_REDEEM_VALUES.indexOf(config.glmResetAutoUseBefore) >= 0 ? config.glmResetAutoUseBefore : "5m";
		syncAutoRedeemControls();
		SHOW_BALANCES.checked = config.showBalances !== false;
		LOCALE_SELECT.value = normalizeLocale(config.locale);
		if (UPDATE_VERSION) {
			const app = state.settings && state.settings.app ? state.settings.app : null;
			UPDATE_VERSION.textContent = app && app.version ? app.version : "—";
		}

		LOW_BALANCE_WARN.value = String(numberOf(config.lowBalanceWarn) ?? 5);
		LOW_BALANCE_CRITICAL.value = String(numberOf(config.lowBalanceCritical) ?? 1);

		const modeInputs = document.getElementsByName("panelMode");
		const panelMode = normalizePanelMode(config.panelMode);
		for (const input of modeInputs) {
			input.checked = input.value === panelMode;
			input.disabled = !NATIVE;
		}

		SETTINGS_PATH.textContent = state.settings && state.settings.file ? state.settings.file : "~/.dsh-provider-usage/desktop.json";
		renderSettingsWarnings();
		editAccount(null);
		renderExtraAccounts();

		updateLaunchUI();
		renderUpdateSettings();
	}

	/**
	 * Values a hand-edited settings file set that the server ignored (a host,
	 * credential name or path outside the vendor's rules): named here so the
	 * user can see why the file and the running settings disagree.
	 */
	function renderSettingsWarnings() {
		if (!SETTINGS_WARNINGS || !SETTINGS_WARNINGS_LIST) return;
		const warnings = state.settings && Array.isArray(state.settings.warnings) ? state.settings.warnings : [];
		SETTINGS_WARNINGS.hidden = warnings.length === 0;
		SETTINGS_WARNINGS_LIST.replaceChildren(...warnings.map((warning) => {
			const item = document.createElement("li");
			item.textContent = String(warning);
			return item;
		}));
	}

	/** Presence/source of one editable key, from the last settings payload. */
	function credentialStatus(provider) {
		const statuses = state.settings && state.settings.credentials;
		const status = statuses && typeof statuses === "object" ? statuses[provider] : null;
		return status && typeof status === "object"
			? status
			: { ref: "", configured: false, source: null };
	}

	function credentialNoteText(status) {
		if (!status.configured) return t("credentials.missing");
		if (status.source === "override") return t("credentials.legacy");
		if (status.source === "keychain") return t("credentials.saved");
		return t("credentials.fromEnv", { ref: status.ref || "" });
	}
	// Every online account uses the same editor. Existing full-feature adapters
	// retain their configured route, Keychain reference and optional CLI login.
	const ACCOUNT_TYPES = {
		OPENROUTER: "OpenRouter", VERCEL: "Vercel AI Gateway", DEEPSEEK: "DeepSeek",
		OPENCODE_GO: "OpenCode GO", COMMAND_CODE: "Command Code",
		GLM_CN: "GLM · BigModel", GLM_INTL: "GLM · Z.ai",
		KIMI_CN: "Kimi Code · CN", KIMI_INTL: "Kimi Code · Intl",
		MINIMAX_CN: "MiniMax · CN", MINIMAX_INTL: "MiniMax · Intl",
		XIAOMI: "Xiaomi MiMo",
		XIAOMI_TOKEN_PLAN_CN: "Xiaomi MiMo Token Plan · CN",
		XIAOMI_TOKEN_PLAN_SGP: "Xiaomi MiMo Token Plan · SGP",
		XIAOMI_TOKEN_PLAN_AMS: "Xiaomi MiMo Token Plan · AMS",
		MOONSHOT_CN: "Moonshot · CN", MOONSHOT_INTL: "Moonshot · Intl",
		get QWEN_TOKEN_PLAN_TEAM_CN() { return t("extra.qwenTeam") + " · CN"; },
		get QWEN_TOKEN_PLAN_TEAM_INTL() { return t("extra.qwenTeam") + " · Intl"; },
		get QWEN_TOKEN_PLAN_INDIVIDUAL_CN() { return t("extra.qwenIndividual") + " · CN"; },
		get QWEN_TOKEN_PLAN_INDIVIDUAL_INTL() { return t("extra.qwenIndividual") + " · Intl"; },
		GITHUB_COPILOT: "GitHub Copilot",
		OPENCODE_CONSOLE: "OpenCode Console"
	};
	const ADAPTERS = {
		deepseek: { type: "DEEPSEEK", key: "deepseek" },
		"opencode-go": { type: "OPENCODE_GO", key: "opencodeGo" },
		"opencode-console": { type: "OPENCODE_CONSOLE", key: "opencodeConsole", local: "opencode" },
		"command-code": { type: "COMMAND_CODE", key: "commandCode", local: "commandCode" },
		glm: { type: "GLM", key: "glm", regions: { bigmodel: "CN", zai: "INTL" } },
		kimi: { type: "KIMI", key: "kimi", regions: { cn: "CN", intl: "INTL" } },
		minimax: { type: "MINIMAX", key: "minimax", regions: { cn: "CN", intl: "INTL" } }
	};
	const extraUI = {};
	for (const id of ["settings", "vendor", "list", "key", "alias", "save", "cancel", "status", "codex", "claude"]) {
		extraUI[id] = document.getElementById("extra-" + id);
	}
	const moreProviders = document.getElementById("more-providers");
	let discovered = {};
	let discoveryRequest = 0;
	let editingAccount = null;
	let accountBusy = false;

	async function discoverProviders() {
		const request = ++discoveryRequest;
		try {
			const data = await api("/api/discovery");
			if (request !== discoveryRequest || !Array.isArray(data?.vendors)) return;
			discovered = data;
			renderExtraAccounts();
		} catch { /* Local discovery must never block editing configured accounts. */ }
	}

	function adapterAccounts() {
		const result = [];
		for (const [provider, adapter] of Object.entries(ADAPTERS)) {
			const status = credentialStatus(provider);
			if (!status.configured && !discovered[adapter.local]) continue;
			const region = state.config[adapter.key + "BaseUrl"] ? "custom" : state.config[adapter.key + "Region"] || "auto";
			const suffix = adapter.regions?.[region];
			const vendor = adapter.type + (suffix ? "_" + suffix : "");
			const label = ACCOUNT_TYPES[vendor] || PROVIDER_INDEX[provider].name + " · " + (region === "auto" ? t("extra.auto") : region);
			result.push({
				provider, vendor, label,
				alias: state.config.accountAliases?.[provider] || "",
				enabled: state.config[adapter.key + "Enabled"] !== false,
				canRemove: status.source === "keychain" || status.source === "override",
				source: status.configured ? credentialNoteText(status) : t("discovery.local")
			});
		}
		return result;
	}

	function accountFamily(vendor) {
		return vendor.replace(/_(CN|INTL|SGP|AMS)$/, "");
	}

	// Hints and immediate form feedback mirror the server-side account
	// checks. Only the server resolves environment or Keychain values.
	const ACCOUNT_KEYS = {
		XIAOMI: ["extra.mimoKey", /^sk-\S+$/],
		XIAOMI_TOKEN_PLAN: ["extra.mimoKey", /^tp-\S+$/],
		QWEN_TOKEN_PLAN_TEAM: ["extra.qwenTeamKey", /^(?:seat:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[^\s:]+|bl:(?:[A-Za-z0-9][A-Za-z0-9_-]{0,63})?:[A-Za-z0-9][A-Za-z0-9_-]*)$/],
		QWEN_TOKEN_PLAN_INDIVIDUAL: ["extra.qwenIndividualKey", /^(?:bl|bl:[A-Za-z0-9][A-Za-z0-9_-]{0,63}|console:(?!sk-)\S+)$/],
		GITHUB_COPILOT: ["extra.copilotKey", /^(?:copilot-cli|github_pat_[A-Za-z0-9_-]+(?:\|(?:credits|requests)=[1-9]\d*)?)$/]
	};

	function updateAccountHint() {
		const hint = document.getElementById("extra-key-hint");
		const rule = ACCOUNT_KEYS[accountFamily(extraUI.vendor.value)];
		hint.textContent = rule ? t(rule[0]) : "";
		hint.hidden = !rule;
	}

	function editAccount(row) {
		editingAccount = row;
		extraUI.vendor.replaceChildren();
		const options = row ? [[row.vendor, row.label || ACCOUNT_TYPES[row.vendor]]] : Object.entries(ACCOUNT_TYPES);
		// Offer only regions of the same product. MiMo balance and Token
		// Plan credentials, like Moonshot and Kimi Code, are independent.
		if (row) {
			for (const [vendor, label] of Object.entries(ACCOUNT_TYPES)) {
				if (vendor !== row.vendor && accountFamily(vendor) === accountFamily(row.vendor)) options.push([vendor, label]);
			}
		}
		for (const [value, name] of options) {
			const option = el("option", "", value === "OPENCODE_CONSOLE" ? t("extra.source") : name);
			option.value = value;
			extraUI.vendor.appendChild(option);
		}
		extraUI.vendor.disabled = options.length === 1;
		extraUI.vendor.value = row ? row.vendor : options[0][0];
		updateAccountHint();
		extraUI.alias.value = row ? row.alias : "";
		extraUI.alias.placeholder = t("extra.alias");
		extraUI.key.value = "";
		extraUI.key.placeholder = t(row ? "extra.keep" : "credentials.placeholder");
		extraUI.save.textContent = t(row ? "credentials.save" : "extra.add");
		extraUI.cancel.hidden = !row;
		extraUI.status.textContent = "";
	}

	async function changeAccount(body) {
		if (accountBusy || state.saving) return;
		accountBusy = true;
		extraUI.settings.disabled = true;
		SETTINGS_SAVE.disabled = true;
		extraUI.status.textContent = t("credentials.saving");
		try {
			const result = await api(body.provider ? "/api/credentials" : "/api/accounts", { method: "POST", body });
			if (body.provider) {
				state.settings.credentials = result.credentials;
				state.settings.config = state.config = result.config;
				if (body.provider === "glm" && (body.value || body.region || body.action === "delete")) {
					AUTO_REDEEM_TOGGLE.checked = false;
				}
				syncAutoRedeemControls();
			} else {
				state.config.extraAccounts = result.extraAccounts;
				if (body.action === "delete") {
					discovered.vendors = (discovered.vendors || []).filter(vendor => accountFamily(vendor) !== accountFamily(body.vendor));
				}
			}
			alertBaselines.clear();
			state.balances = {};
			if (body.action === "add" || (body.provider && body.provider === editingAccount?.provider)
				|| (body.ref && body.ref === editingAccount?.ref)) editAccount(null);
			renderExtraAccounts();
			extraUI.status.textContent = t("settings.saved");
			if (state.inflight) await state.inflight;
			void refreshUsage({ force: true });
		} catch (error) {
			renderExtraAccounts();
			extraUI.status.textContent = t(error.status === 400 ? "extra.invalid" : "extra.failed");
		} finally {
			accountBusy = false;
			extraUI.settings.disabled = false;
			SETTINGS_SAVE.disabled = state.saving;
		}
	}

	function accountRequest(account, action, changes = {}) {
		const { provider, ref, enabled, alias, vendor } = account;
		return changeAccount({ provider, ref, action, enabled, alias, vendor, value: "", ...changes });
	}

	function renderAccount(account) {
		const label = (account.label || ACCOUNT_TYPES[account.vendor]) + " · " + (account.alias || t("extra.default"));
		const row = el("div", "credential-controls extra-account");
		const heading = el("span", "credential-label", label);
		if (account.source) heading.appendChild(el("small", "settings-hint", account.source));
		row.appendChild(heading);
		const toggle = el("input", "switch");
		toggle.type = "checkbox";
		toggle.checked = account.enabled;
		toggle.setAttribute("aria-label", label);
		toggle.addEventListener("change", () => accountRequest(account, "edit", { enabled: toggle.checked }));
		row.appendChild(toggle);
		const edit = el("button", "button button-ghost", t("extra.edit"));
		edit.type = "button";
		edit.setAttribute("aria-label", t("extra.edit") + " · " + label);
		edit.addEventListener("click", () => {
			moreProviders.open = true;
			editAccount(account);
			extraUI.alias.focus();
		});
		row.appendChild(edit);
		if (account.canRemove !== false) {
			const remove = el("button", "button button-ghost", t("extra.delete"));
			remove.type = "button";
			remove.setAttribute("aria-label", t("extra.delete") + " · " + label);
			let armed = false;
			remove.addEventListener("click", () => {
				if (armed) return accountRequest(account, "delete");
				armed = true;
				remove.textContent = t("extra.confirm");
				setTimeout(() => { armed = false; remove.textContent = t("extra.delete"); }, 4000);
			});
			row.appendChild(remove);
		}
		return row;
	}

	function renderExtraAccounts() {
		if (!state.config) return;
		const extra = state.config.extraAccounts || { accounts: [] };
		const primary = adapterAccounts();
		const rows = [...primary, ...extra.accounts.map(row => ({
			...row,
			source: credentialNoteText({ configured: true, ref: row.ref,
				source: /_KEY_[0-9A-F]{32}$/.test(row.ref) ? "keychain" : "env" })
		}))];
		extraUI.list.replaceChildren(...rows.map(renderAccount));
		document.getElementById("glm-reset-options").hidden = !primary.some(account => account.provider === "glm");
		const snapshots = [], hiddenSnapshots = [];
		for (const id of ["codex", "claude"]) {
			extraUI[id].checked = Boolean(extra[id]);
			(extra[id] || discovered[id] ? snapshots : hiddenSnapshots).push(document.getElementById("switch-" + id));
		}
		document.getElementById("configured-snapshots").replaceChildren(...snapshots);
		document.getElementById("more-snapshots").replaceChildren(...hiddenSnapshots);
		const detected = document.getElementById("detected-accounts");
		detected.replaceChildren();
		for (const vendor of discovered.vendors || []) {
			if (!Object.hasOwn(ACCOUNT_TYPES, vendor) || extra.accounts.some(a => accountFamily(a.vendor) === accountFamily(vendor))) continue;
			const row = el("div", "credential-controls extra-account");
			const label = el("div", "switch-text");
			label.appendChild(el("strong", "", ACCOUNT_TYPES[vendor]));
			label.appendChild(el("small", "", t("discovery.key")));
			row.appendChild(label);
			const use = el("button", "button button-ghost", t("discovery.import"));
			use.type = "button";
			use.addEventListener("click", () => changeAccount({ action: "import", vendor }));
			row.appendChild(use);
			detected.appendChild(row);
		}
		document.getElementById("providers-empty").hidden = Boolean(rows.length || snapshots.length || detected.children.length);
	}

	function bindExtraAccounts() {
		extraUI.vendor.addEventListener("change", () => {
			if (!editingAccount) extraUI.key.value = "";
			updateAccountHint();
		});
		for (const input of [extraUI.alias, extraUI.key]) {
			input.addEventListener("input", () => { extraUI.cancel.hidden = false; });
			input.addEventListener("keydown", event => {
				if (event.key === "Enter") {
					event.preventDefault();
					submit();
				}
			});
		}
		const submit = () => {
			const vendor = extraUI.vendor.value;
			const alias = extraUI.alias.value.trim().toUpperCase();
			const value = extraUI.key.value.trim();
			const rule = ACCOUNT_KEYS[accountFamily(vendor)];
			if (value && rule && !rule[1].test(value)) {
				extraUI.status.textContent = t(rule[0]);
				return;
			}
			const primary = adapterAccounts();
			const present = [...primary, ...(state.config.extraAccounts?.accounts || [])];
			const same = account => editingAccount && (account.provider
				? account.provider === editingAccount.provider : account.ref === editingAccount.ref);
			if (present.some(account => !same(account) && account.vendor === vendor && account.alias === alias)) {
				extraUI.status.textContent = t("extra.aliasNeeded");
				return;
			}
			if (editingAccount) {
				const changes = { alias, value, vendor };
				if (editingAccount.provider && vendor !== editingAccount.vendor) changes.region = vendor.split("_").pop();
				return accountRequest(editingAccount, "edit", changes);
			}
			const [provider] = Object.entries(ADAPTERS).find(([, adapter]) =>
				adapter.type === vendor || (adapter.regions && vendor.startsWith(adapter.type + "_"))) || [];
			const occupied = primary.some(account => account.provider === provider);
			if (!value || (occupied && vendor === "OPENCODE_CONSOLE")) {
				extraUI.status.textContent = t("extra.invalid");
				return;
			}
			const body = { action: "add", vendor, alias, value, enabled: true };
			if (provider && !occupied) {
				body.provider = provider;
				if (ADAPTERS[provider].regions) body.region = vendor.split("_").pop();
			}
			return changeAccount(body);
		};
		extraUI.save.addEventListener("click", submit);
		extraUI.cancel.addEventListener("click", () => editAccount(null));
		for (const input of [extraUI.codex, extraUI.claude]) input.addEventListener("change", () =>
			changeAccount({ action: "snapshots", codex: extraUI.codex.checked, claude: extraUI.claude.checked }));
	}
	async function loadSettings() {
		try {
			const payload = await api("/api/settings");
			state.settings = payload;
			state.config = payload && payload.config ? payload.config : null;
			setLanguage(resolveLang(state.config && state.config.locale));
			buildSelects();
			populateSettings();
			if (NATIVE && state.config && state.config.panelMode) {
				nativePost({ type: "panel-mode", mode: normalizePanelMode(state.config.panelMode) });
			}
			if (state.usage) renderUsage();
			else renderStatus();
			return true;
		} catch (error) {
			return false;
		}
	}

	function addPanelModeNote() {
		if (NATIVE) return;
		const segmented = document.querySelector(".segmented");
		if (!segmented || document.getElementById("panel-mode-note")) return;
		const note = el("p", "settings-hint", t("settings.browserOnly"));
		note.id = "panel-mode-note";
		segmented.parentElement.appendChild(note);
	}

	/** The element that had focus when the sheet opened; focus returns there. */
	let settingsOpener = null;

	async function openSettings() {
		hideTip();
		if (!SETTINGS_EL.hidden) {
			populateSettings();
			SETTINGS_TITLE.focus();
			return;
		}
		// Captured before any await: by the time the sheet opens the click may
		// already have moved focus.
		const active = document.activeElement;
		const opener = active && active !== document.body && active !== document.documentElement ? active : null;
		if (!state.config) {
			const loaded = await loadSettings();
			if (!loaded) {
				showToast(t("settings.loadFailed"));
				return;
			}
		}
		settingsOpener = opener;
		moreProviders.open = false;
		void discoverProviders();
		populateSettings();
		SETTINGS_EL.hidden = false;
		SETTINGS_EL.setAttribute("aria-hidden", "false");
		nativePost({ type: "settings", open: true });
		setSettingsStatus("", null);
		SETTINGS_TITLE.focus();
		nativePostHeight();
	}

	function closeSettings() {
		if (SETTINGS_EL.hidden) return;
		editAccount(null);
		SETTINGS_EL.hidden = true;
		SETTINGS_EL.setAttribute("aria-hidden", "true");
		nativePost({ type: "settings", open: false });
		const opener = settingsOpener;
		settingsOpener = null;
		if (opener && typeof opener.focus === "function" && opener.isConnected !== false) opener.focus();
		else SETTINGS_BUTTON.focus();
		nativePostHeight();
	}

	const SETTINGS_FOCUSABLE = "summary, a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

	/** The visible controls of the open sheet, in document order. */
	function settingsFocusables() {
		if (!SETTINGS_EL || typeof SETTINGS_EL.querySelectorAll !== "function") return [];
		return Array.from(SETTINGS_EL.querySelectorAll(SETTINGS_FOCUSABLE)).filter((node) => {
			if (!node || node.hidden) return false;
			if (node.tagName !== "SUMMARY" && node.closest?.("details:not([open])")) return false;
			return !(node.getAttribute && node.getAttribute("aria-hidden") === "true");
		});
	}

	/**
	 * Keep Tab inside the sheet: the panel behind it is covered but still in the
	 * tab order, so without this the focus ring disappears under the overlay
	 * after the last control.
	 */
	function trapSettingsFocus(event) {
		if (!event || event.key !== "Tab" || SETTINGS_EL.hidden) return;
		const items = settingsFocusables();
		if (items.length === 0) {
			if (typeof event.preventDefault === "function") event.preventDefault();
			SETTINGS_TITLE.focus();
			return;
		}
		const first = items[0];
		const last = items[items.length - 1];
		const active = document.activeElement;
		const inside = active && typeof SETTINGS_EL.contains === "function" ? SETTINGS_EL.contains(active) : false;
		if (event.shiftKey) {
			// The title sits before the first control and is focused on open.
			if (active === first || active === SETTINGS_TITLE || !inside) {
				event.preventDefault();
				last.focus();
			}
		} else if (active === last || !inside) {
			event.preventDefault();
			first.focus();
		}
	}

	/** The control a settings key maps to in this sheet, when it has one. */
	function settingsControlFor(field) {
		if (field === "refreshMs") return REFRESH_SELECT;
		if (field === "cacheMs") return CACHE_SELECT;
		if (field === "locale") return LOCALE_SELECT;
		if (field === "glmResetAutoUse") return AUTO_REDEEM_TOGGLE;
		if (field === "glmResetAutoUseBefore") return AUTO_REDEEM_BEFORE;
		if (field === "showBalances") return SHOW_BALANCES;
		if (field === "panelMode") return document.querySelector('input[name="panelMode"]:checked');
		return null;
	}

	/** Every control a save can mark: one list for setting and clearing. */
	function settingsMarkableControls() {
		const modes = Array.from(document.getElementsByName("panelMode") || []);
		return [
			REFRESH_SELECT, CACHE_SELECT, LOCALE_SELECT, AUTO_REDEEM_TOGGLE,
			AUTO_REDEEM_BEFORE, SHOW_BALANCES,
			...modes
		].filter((control) => control && typeof control === "object");
	}

	/** Drop every invalid mark an earlier save left. */
	function clearSettingsFieldMarks() {
		for (const control of settingsMarkableControls()) {
			if (control.classList) control.classList.remove("is-invalid");
			if (typeof control.removeAttribute === "function") control.removeAttribute("aria-invalid");
		}
	}

	/**
	 * Mark the control a refused patch names (`400 { error, field, message }`)
	 * and put the focus on it, so the message and the field agree.
	 */
	function markSettingsField(error) {
		const payload = error && error.payload ? error.payload : null;
		if (!payload || payload.error !== "invalid-setting" || typeof payload.field !== "string") return;
		const control = settingsControlFor(payload.field);
		if (!control) return;
		if (control.classList) control.classList.add("is-invalid");
		if (typeof control.setAttribute === "function") control.setAttribute("aria-invalid", "true");
		if (typeof control.focus === "function") control.focus();
	}

	async function saveSettings(event) {
		event.preventDefault();
		if (accountBusy || state.saving || !state.config) return;
		if (extraUI.key.value || extraUI.alias.value !== (editingAccount?.alias || "")
			|| (editingAccount && extraUI.vendor.value !== editingAccount.vendor)) {
			moreProviders.open = true;
			extraUI.status.textContent = t("extra.pending");
			extraUI.save.focus();
			return;
		}
		const modeInput = document.querySelector('input[name="panelMode"]:checked');
		const patch = {
			glmResetAutoUse: AUTO_REDEEM_TOGGLE.checked,
			glmResetAutoUseBefore: AUTO_REDEEM_VALUES.indexOf(AUTO_REDEEM_BEFORE.value) >= 0 ? AUTO_REDEEM_BEFORE.value : "5m",
			refreshMs: Number(REFRESH_SELECT.value),
			cacheMs: Number(CACHE_SELECT.value),
			panelMode: normalizePanelMode(modeInput && NATIVE ? modeInput.value : state.config.panelMode),
			showBalances: SHOW_BALANCES.checked,
			locale: normalizeLocale(LOCALE_SELECT.value)
		};
		// An emptied number field keeps the saved value instead of becoming 0.
		for (const [key, input] of [["lowBalanceWarn", LOW_BALANCE_WARN], ["lowBalanceCritical", LOW_BALANCE_CRITICAL]]) {
			if (input.value.trim() === "") continue;
			const value = Number(input.value);
			if (Number.isFinite(value)) patch[key] = value;
		}

		state.saving = true;
		setSettingsBusy(true);
		setSettingsStatus("", null);
		clearSettingsFieldMarks();
		try {
			const payload = await api("/api/settings", { method: "POST", body: patch });
			state.settings = payload;
			alertBaselines.clear();
			state.config = payload && payload.config ? payload.config : state.config;
			setLanguage(resolveLang(state.config.locale));
			buildSelects();
			populateSettings();
			renderUsage();
			if (NATIVE) nativePost({ type: "panel-mode", mode: normalizePanelMode(state.config.panelMode) });
			closeSettings();
			showToast(t("settings.saved"));
			refreshUsage({ force: false });
		} catch (error) {
			markSettingsField(error);
			setSettingsStatus(t("settings.saveFailed", { error: error.message }), false);
		} finally {
			state.saving = false;
			setSettingsBusy(false);
		}
	}

	async function onLaunchToggle() {
		if (state.launchBusy) return;
		const launch = state.settings && state.settings.launchAtLogin;
		if (!launch || !launch.appInstalled) {
			updateLaunchUI();
			return;
		}
		const desired = LAUNCH_TOGGLE.checked;
		state.launchBusy = true;
		LAUNCH_TOGGLE.disabled = true;
		LAUNCH_NOTE.textContent = t("settings.launchUpdating");
		try {
			const payload = await api("/api/launch-at-login", { method: "POST", body: { enabled: desired } });
			if (payload && payload.launchAtLogin) {
				state.settings.launchAtLogin = Object.assign({}, launch, payload.launchAtLogin);
			}
			setSettingsStatus("", null);
			showToast(desired ? t("settings.launchEnabled") : t("settings.launchDisabled"));
		} catch (error) {
			const unavailable = error.payload && error.payload.error === "app-not-installed";
			setSettingsStatus(unavailable ? t("settings.launchUnavailable") : t("settings.launchFailed", { error: error.message }), false);
		} finally {
			state.launchBusy = false;
			updateLaunchUI();
		}
	}

	function hidePanel() {
		if (NATIVE) {
			nativePost({ type: "hide" });
		} else {
			showToast(t("toast.hideUnavailable"));
		}
	}

	function bindEvents() {
		bindExtraAccounts();
		REFRESH_BUTTON.addEventListener("click", () => {
			refreshUsage({ force: true, manual: true });
		});
		SETTINGS_BUTTON.addEventListener("click", openSettings);
		HIDE_BUTTON.addEventListener("click", hidePanel);
		SETTINGS_CLOSE.addEventListener("click", closeSettings);
		SETTINGS_CANCEL.addEventListener("click", closeSettings);
		SETTINGS_FORM.addEventListener("submit", saveSettings);
		SETTINGS_EL.addEventListener("click", (event) => {
			if (event.target === SETTINGS_EL) closeSettings();
		});
		SETTINGS_EL.addEventListener("keydown", trapSettingsFocus);
		LAUNCH_TOGGLE.addEventListener("change", onLaunchToggle);
		if (UPDATE_BADGE) UPDATE_BADGE.addEventListener("click", onUpdateBadgeClick);
		if (UPDATE_CHECK) UPDATE_CHECK.addEventListener("click", () => {
			void checkForAppUpdate(true, { manual: true });
		});
		AUTO_REDEEM_TOGGLE.addEventListener("change", syncAutoRedeemControls);

		PROVIDERS_EL.addEventListener("click", (event) => {
			const target = event.target;
			if (target && target.classList && target.classList.contains("retry-button")) {
				refreshUsage({ force: true, manual: true });
			}
		});

		document.addEventListener("keydown", (event) => {
			if (event.key === "Escape" && !SETTINGS_EL.hidden) {
				closeSettings();
			}
		});

		document.addEventListener("visibilitychange", () => {
			if (document.hidden) {
				if (state.timer) clearTimeout(state.timer);
				state.timer = null;
				return;
			}
			const age = state.lastFetch ? Date.now() - state.lastFetch : Infinity;
			if (age >= refreshInterval()) refreshUsage({ force: false });
			else scheduleNext();
		});

		window.addEventListener("focus", () => {
			if (document.hidden) return;
			const age = state.lastFetch ? Date.now() - state.lastFetch : Infinity;
			if (age >= Math.max(15000, refreshInterval() / 2)) refreshUsage({ force: false });
		});

		window.addEventListener("online", () => {
			refreshUsage({ force: true });
		});

		window.addEventListener("resize", nativePostHeight);
	}

	async function boot() {
		setLanguage(resolveLang(null));
		document.documentElement.classList.add(NATIVE ? "native" : "browser");
		addPanelModeNote();
		buildSelects();
		bindEvents();
		applyStaticStrings();
		startPeakTicker();
		STATUS_LINE.textContent = t("status.loading");
		setDot("is-load");

		await loadSettings();
		await refreshUsage({ force: true });
		maybeAutoCheckUpdates();

		if (document.fonts && document.fonts.ready) {
			document.fonts.ready.then(nativePostHeight).catch(() => {});
		}
		nativePostHeight();
	}

	// ── app-only update badge and settings ────────────────────────────
	//
	// The macOS app checks npm for a newer dsh-multi-provider-usage release and
	// can hand the published package to its own installer. The DSH widget has a
	// separate update flow and is intentionally not involved here.

	function updateReasonText(reason) {
		if (reason === "development-build" || reason === "app-not-installed") return t("update.devBuild");
		if (reason === "bundle-version-mismatch") return t("update.bundleMismatch");
		if (reason === "build-tools-missing") return t("update.noBuildTools");
		if (reason === "update-in-progress") return t("update.inProgress");
		if (reason === "unsupported-platform") return t("update.unsupported", { reason: reason });
		return typeof reason === "string" ? reason : "";
	}

	function updateErrorMessage(code, fallback) {
		const key = "update.error." + (typeof code === "string" && code !== "" ? code : "update-failed");
		const label = t(key, { message: fallback || "" });
		return label === key ? (fallback || t("update.failed")) : label;
	}

	function renderUpdateSettings() {
		if (!UPDATE_VERSION) return;
		const app = state.settings && state.settings.app ? state.settings.app : null;
		UPDATE_VERSION.textContent = app && app.version ? app.version : "—";
		const data = state.update;
		let status = "";
		if (state.updatePhase === "checking") status = t("update.checking");
		else if (state.updatePhase === "running") status = t("update.running.title", { v: data && data.latest ? data.latest : "" });
		else if (state.updatePhase === "restart") status = t("update.restarting");
		else if (state.updatePhase === "failed") status = t("update.failed.title", { error: state.updateError || t("update.failed") });
		else if (data && data.available) {
			status = data.canApply
				? t("update.availableTitle", { v: data.latest })
				: t("update.unsupported", { reason: updateReasonText(data.reason) });
		} else if (data && data.error) {
			status = t("update.checkFailed", { error: data.error.message || data.error.code || "" });
		} else if (data && data.checkedAt) {
			status = t("update.upToDate", { v: data.current || "" });
		} else {
			status = t("settings.updateIdle");
		}
		if (UPDATE_STATUS) UPDATE_STATUS.textContent = status;
		if (UPDATE_CHECK) UPDATE_CHECK.disabled = state.updatePhase === "checking" || state.updatePhase === "running" || state.updatePhase === "restart";
	}

	function renderUpdate() {
		const data = state.update;
		const phase = state.updatePhase;
		const available = Boolean(data && data.available);
		const visible = available || phase === "running" || phase === "restart" || phase === "failed";
		if (UPDATE_BADGE) {
			UPDATE_BADGE.hidden = !visible;
			if (!visible) {
				UPDATE_BADGE.textContent = "";
				UPDATE_BADGE.title = "";
				UPDATE_BADGE.setAttribute("data-phase", "idle");
			} else {
				let text = "";
				let title = "";
				if (phase === "running") {
					text = t("update.running");
					title = t("update.running.title", { v: data.latest });
				} else if (phase === "restart") {
					text = t("update.restarting");
					title = t("update.restarting");
				} else if (phase === "failed") {
					text = t("update.failed");
					title = t("update.failed.title", { error: state.updateError || t("update.failed") });
				} else {
					text = t("update.available", { v: data.latest });
					title = data.canApply
						? t("update.availableTitle", { v: data.latest })
						: t("update.unsupported", { reason: updateReasonText(data.reason) });
				}
				UPDATE_BADGE.textContent = text;
				UPDATE_BADGE.title = title;
				UPDATE_BADGE.setAttribute("data-phase", phase);
				UPDATE_BADGE.setAttribute("aria-label", title || text);
			}
		}
		renderUpdateSettings();
		nativePostHeight();
	}

	async function checkForAppUpdate(force, options) {
		const manual = Boolean(options && options.manual);
		// A quiet check (the periodic one) only raises the badge: installing
		// while the user is working in the panel would restart it under them.
		const quiet = Boolean(options && options.quiet);
		if (state.updatePhase === "running" || state.updatePhase === "restart") return;
		state.updatePhase = "checking";
		state.updateError = null;
		renderUpdate();
		try {
			const data = await api("/api/update" + (force ? "?refresh=1" : ""));
			state.update = data;
			const job = data && data.job ? data.job : null;
			const jobRunning = job && ["starting", "downloading", "verifying", "extracting", "installing"].includes(job.phase);
			if (jobRunning) {
				// The app is restarting into an update that was already started;
				// follow its journal instead of starting a second install.
				state.updatePhase = "running";
				startUpdatePoll();
			} else if (job && job.phase === "failed") {
				state.updatePhase = "failed";
				state.updateError = job.message || t("update.failed");
			} else {
				state.updatePhase = data && data.available ? "available" : "idle";
				state.updateError = data && data.error ? (data.error.message || data.error.code || "") : null;
				// Every startup or user check installs on the spot; there is no
				// confirmation step. A quiet check waits for a click on the badge.
				if (data && data.available && data.canApply && !quiet) {
					await applyAppUpdate();
					return;
				}
			}
			if (manual && state.updatePhase !== "running") {
				if (state.updatePhase === "failed") showToast(t("update.failed.title", { error: state.updateError }));
				else if (data && data.available) showToast(t("update.availableTitle", { v: data.latest }));
				else if (data && data.error) showToast(t("update.checkFailed", { error: data.error.message || data.error.code || "" }));
				else showToast(t("update.upToDate", { v: data && data.current ? data.current : "" }));
			}
		} catch (error) {
			state.updatePhase = "idle";
			state.updateError = error && error.message ? error.message : String(error);
			if (manual) showToast(t("update.checkFailed", { error: state.updateError }));
		} finally {
			renderUpdate();
		}
	}

	function onUpdateBadgeClick() {
		if (state.updatePhase === "running") return;
		if (state.updatePhase === "restart") {
			showToast(t("update.restarting"));
			return;
		}
		if (state.updatePhase === "failed") {
			void checkForAppUpdate(true, { manual: true });
			return;
		}
		const data = state.update;
		if (!data || !data.available) return;
		if (!data.canApply) {
			showToast(updateReasonText(data.reason));
			openSettings();
			return;
		}
		void applyAppUpdate();
	}

	async function applyAppUpdate() {
		const data = state.update;
		if (!data || !data.available || !data.latest) return;
		if (state.updatePhase === "running" || state.updatePhase === "restart") return;
		state.updatePhase = "running";
		state.updatePollCount = 0;
		state.updatePollErrors = 0;
		state.updateError = null;
		renderUpdate();
		try {
			await api("/api/update", { method: "POST", body: { version: data.latest, confirm: true } });
			showToast(t("update.started", { v: data.latest }));
			startUpdatePoll();
		} catch (error) {
			// A local HTTP failure while the installer replaces the app usually
			// means the server went away; keep polling instead of claiming failure.
			if (error && typeof error.status === "number") {
				const code = error.payload && error.payload.error ? error.payload.error : "update-failed";
				state.updatePhase = "failed";
				state.updateError = updateErrorMessage(code, error.message || "");
				showToast(t("update.failed.title", { error: state.updateError }));
				renderUpdate();
			} else {
				state.updatePhase = "running";
				showToast(t("update.restarting"));
				startUpdatePoll();
			}
		}
	}

	function startUpdatePoll() {
		if (state.updatePollTimer) clearTimeout(state.updatePollTimer);
		state.updatePollTimer = setTimeout(async () => {
			state.updatePollTimer = null;
			if (state.updatePhase !== "running") return;
			try {
				const data = await api("/api/update");
				state.update = data;
				state.updatePollErrors = 0;
				const job = data && data.job ? data.job : null;
				if (job && job.phase === "failed") {
					state.updatePhase = "failed";
					state.updateError = job.message || t("update.failed");
					showToast(t("update.failed.title", { error: state.updateError }));
					renderUpdate();
					return;
				}
				// The runner is done or its journal is already gone (the new app
				// removes it on launch). Stop the 2 s poll instead of spinning
				// forever when the restart does not happen.
				if (job && job.phase === "installed") {
					state.updatePhase = "restart";
					showToast(t("update.restarting"));
					renderUpdate();
					return;
				}
				if (job === null) {
					state.updatePollCount = (state.updatePollCount || 0) + 1;
					if (state.updatePollCount >= 3) {
						state.updatePhase = "restart";
						showToast(t("update.restarting"));
						renderUpdate();
						return;
					}
				} else {
					state.updatePollCount = 0;
				}
				startUpdatePoll();
			} catch (error) {
				// The old server disappears while the installer replaces the app.
				// Keep polling for a while; if nothing comes back, end in the
				// failed phase (which keeps the retry path available) instead of
				// leaving the badge on "Updating…" forever.
				state.updatePollErrors = (state.updatePollErrors || 0) + 1;
				if (state.updatePollErrors >= 15) {
					state.updatePhase = "failed";
					state.updateError = error && error.message ? error.message : String(error);
					showToast(t("update.failed.title", { error: state.updateError }));
					renderUpdate();
					return;
				}
				startUpdatePoll();
			}
		}, 2000);
	}

	// A panel started as a login item can stay open for weeks. The server only
	// contacts the registry once its own cache is stale (24 h after a success,
	// 1 h after a failure), so asking again costs one local request; the hooks
	// guard keeps the interval out of environments without timers.
	const UPDATE_RECHECK_MS = 6 * 3600e3;

	function maybeAutoCheckUpdates() {
		if (!NATIVE) return;
		const app = state.settings && state.settings.app ? state.settings.app : null;
		if (!app || !app.installed) return;
		void checkForAppUpdate(false);
		if (state.updateRecheckTimer !== null || typeof setInterval !== "function") return;
		state.updateRecheckTimer = setInterval(() => {
			if (document.hidden) return;
			if (state.updatePhase !== "idle" && state.updatePhase !== "available") return;
			void checkForAppUpdate(false, { quiet: true });
		}, UPDATE_RECHECK_MS);
	}
	window.dshRefresh = (force) => refreshUsage({ force: force !== false, manual: true });
	window.dshOpenSettings = () => { openSettings(); };
	window.dshCheckForUpdates = (force) => {
		void checkForAppUpdate(force !== false, { manual: true });
	};
	window.dshSetManualSize = (enabled) => {
		const manual = Boolean(enabled);
		document.documentElement.classList.toggle("manual-size", manual);
		if (!manual) {
			// The page may be returning to the same content height it had before
			// the manual resize; force a fresh measurement and native post.
			lastHeight = 0;
			nativePostHeight();
		}
	};

	boot().catch((error) => {
		renderErrorState(error);
		renderStatus();
	});
})();
