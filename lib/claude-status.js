#!/usr/bin/env node
// Opt-in Claude Code statusLine command. Never echo the original input,
// even on parse errors. No credential lookup, subprocesses or network.
import { writePrivateFileSync } from "../desktop/lib/atomic-write.mjs";
import { claudePath, reduceClaudeLimits } from "./providers/claude-snapshot.js";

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
	// Missing rate limits (for example after logout) replace old values too.
	const snapshot = reduceClaudeLimits(input.rate_limits);
	writePrivateFileSync(claudePath(), JSON.stringify(snapshot));
	if (!process.argv.includes("--quiet")) {
		const line = [];
		if (snapshot.five_hour) line.push("5h " + snapshot.five_hour.used_percentage + "%");
		if (snapshot.seven_day) line.push("7d " + snapshot.seven_day.used_percentage + "%");
		if (line.length) console.log(line.join(" · "));
	}
} catch {
	console.error("dsh-quota-claude: could not read or save the Claude Code status line.");
	process.exitCode = 1;
}
