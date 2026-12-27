#!/usr/bin/env node
// Opt-in Claude Code statusLine command. Never echo the original input,
// even on parse errors. No credential lookup, subprocesses or network.
import { claudePath, saveClaudeSnapshot } from "./providers/claude-snapshot.js";

// Use invocation time, not the time an arbitrarily slow stdin reaches EOF.
const startedAt = Math.floor(performance.timeOrigin);
try {
	const chunks = [];
	let size = 0;
	for await (const chunk of process.stdin) {
		size += chunk.length;
		if (size > 1024 * 1024) throw new Error("size");
		chunks.push(chunk);
	}
	const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
	if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("shape");
	const snapshot = await saveClaudeSnapshot(claudePath(), input.rate_limits, startedAt);
	if (snapshot && !process.argv.includes("--quiet")) {
		const line = [];
		if (snapshot.five_hour) line.push("5h " + snapshot.five_hour.used_percentage + "%");
		if (snapshot.seven_day) line.push("7d " + snapshot.seven_day.used_percentage + "%");
		if (line.length) console.log(line.join(" · "));
	}
} catch {
	console.error("dsh-quota-claude: could not read or save the Claude Code status line.");
	process.exitCode = 1;
}
