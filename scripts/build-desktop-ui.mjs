// Build the desktop panel assets. desktop/ui/app.js is a classic browser script
// (index.html loads it with a plain <script src="app.js"></script> and the tests
// evaluate it as one script in a vm context) and desktop/ui/style.css is a plain
// stylesheet loaded by index.html, so neither can be split into real modules.
// Both are instead kept as ordered fragments — desktop/ui/app-parts/*.js and
// desktop/ui/style-parts/*.css (see the index.mjs manifest in each directory) —
// and this script concatenates each banner plus its parts into the generated
// file.
//
// Both generated files are committed and desktop/build.mjs copies exactly them
// (not the fragments) into the .app bundle, so neither may ever go stale:
// test/desktop-ui.test.mjs re-runs these concatenations and fails when a
// committed file differs.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as appManifest from "../desktop/ui/app-parts/index.mjs";
import * as styleManifest from "../desktop/ui/style-parts/index.mjs";

// fileURLToPath, not .pathname: a URL pathname stays percent-encoded, so a
// checkout living under a path with a space (or any other reserved char) would
// hand the fragment reads a path that does not exist.
const uiDir = fileURLToPath(new URL("../desktop/ui/", import.meta.url));

/**
 * Concatenates one manifest's banner and ordered parts into a single file.
 * @param {{ banner: string[], parts: string[] }} manifest
 * @param {string} partsDir directory holding the fragments
 * @param {string} outPath generated file to write
 * @returns {Promise<string>} the concatenated source
 */
async function build(manifest, partsDir, outPath) {
	const fragments = await Promise.all(manifest.parts.map(name => readFile(join(partsDir, name), "utf8")));
	const source = manifest.banner.join("\n") + fragments.join("");
	await writeFile(outPath, source);
	return source;
}

await Promise.all([
	build(appManifest, join(uiDir, "app-parts"), join(uiDir, "app.js")),
	build(styleManifest, join(uiDir, "style-parts"), join(uiDir, "style.css"))
]);
console.log("built desktop/ui/app.js and desktop/ui/style.css");
