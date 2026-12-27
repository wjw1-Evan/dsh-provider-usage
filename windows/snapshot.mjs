// One read per Windows refresh. Only send display data to the local UI.
import { createUsageCollector } from "../desktop/lib/usage.mjs";
import { pathToFileURL } from "node:url";

const keys = {
	deepseek: "DEEPSEEK_API_KEY",
	opencodeGo: "OPENCODE_GO_API_KEY",
	commandCode: "COMMANDCODE_API_KEY",
	glm: "ZAI_API_KEY",
	kimi: "KIMI_API_KEY",
	minimax: "MINIMAX_API_KEY"
};

export function panelConfig(env) {
	const enabled = Object.fromEntries(Object.entries(keys).map(([id, name]) =>
		[id + "Enabled", Boolean(env[name]?.trim())]));
	return { ...enabled, glmRegion: "zai", opencodeConsoleEnabled: false, glmResetAutoUse: false };
}

export function displayLines({ providers }) {
	return providers.map(p => {
		const lines = [p.name || p.id];
		if (p.status === "error") lines.push("Check credentials or connection");
		else {
			if (Number.isFinite(p.balance?.amount)) lines.push(p.balance.currency + "  " + p.balance.amount.toFixed(2));
			for (const w of p.windows ?? []) {
				if (Number.isFinite(w.percent)) lines.push(w.key + "   " + Math.round(w.percent * 10) / 10 + "% used");
			}
			if (lines.length === 1) lines.push("No reading available");
		}
		return lines.join("\n");
	}).join("\n\n") || "Set a provider environment variable, then reopen.\n\n" + Object.values(keys).join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const config = panelConfig(process.env);
	const collector = createUsageCollector({ getConfig: () => config, env: process.env });
	process.stdout.write(displayLines(await collector.collect(false)));
}
