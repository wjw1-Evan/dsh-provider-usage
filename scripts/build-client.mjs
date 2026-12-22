// Build the publishable client bundle. lib/client.js is a hand-authored
// module-loader bundle whose declarations all live inside one factory closure,
// so it is kept as ordered fragments in lib/client/parts/*.js (see
// lib/client/index.js for the manifest). This script concatenates the parts
// (plus a generated-file banner) into lib/client.js, then minifies that into
// lib/client.min.js. The minified file is committed (not gitignored) so a
// clean checkout — including one updated in place by DSH's plugin manager —
// serves fresh client code without a build step; tests re-run this script and
// fail when the committed files are stale. DSH serves the file the `./client`
// export points to verbatim, so minifying here cuts every client boot's
// transfer and parse cost.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { banner, parts } from "../lib/client/index.js";

// fileURLToPath, not .pathname: a URL pathname stays percent-encoded, so a
// checkout living under a path with a space (or any other reserved char)
// would hand esbuild a path it cannot resolve.
const clientDir = fileURLToPath(new URL("../lib/client", import.meta.url));
const bundlePath = fileURLToPath(new URL("../lib/client.js", import.meta.url));
const outfile = fileURLToPath(new URL("../lib/client.min.js", import.meta.url));

const fragments = await Promise.all(parts.map(name => readFile(join(clientDir, "parts", name), "utf8")));
const source = banner.join("\n") + fragments.join("");
await writeFile(bundlePath, source);

await build({
	entryPoints: [bundlePath],
	outfile,
	minify: true,
	legalComments: "none",
	// esbuild defaults to ASCII output, which turns every Chinese label and
	// emoji into a six-byte \uXXXX escape. The browser decodes the bundle as
	// UTF-8 anyway, so emitting the characters verbatim is ~7 KB (6%) less
	// source to transfer and parse on every client boot.
	charset: "utf8",
	logLevel: "warning"
});
console.log("built lib/client.min.js");
