// provider-usage-spike — zero-dependency MCP stdio server.
//
// Framing: newline-delimited JSON-RPC (MCP stdio standard). ZCode's MCP
// client speaks newline-delimited JSON-RPC only.
//
// Serves the side-pane panel as a ui:// resource and exposes two sample
// tools with _meta.ui.visibility ["model", "app"] so both the model and
// the panel bridge may call them.

import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER_INFO = { name: "provider-usage-spike", version: "0.1.3" };
const LATEST = "2025-11-25";
const SUPPORTED = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const PANEL_URI = "ui://provider-usage-spike/panel.html";
const HTML_MIME = "text/html;profile=mcp-app";
const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PANEL_META = { "zcode/csp": {} };
// sample data (spike only; real package reads vendor APIs)
const SAMPLE_PROVIDERS = [
  { id: "opencode-go", name: "OpenCode GO", balance: "5.01 USD", windows: [
    { label: "5h", percent: 12, reset: "2h 14m" },
    { label: "1w", percent: 34, reset: "2d 9h" },
    { label: "30d", percent: 8, reset: "21d" },
  ] },
];
// providers 2 and 3, pushed into SAMPLE_PROVIDERS (see part p2)
const MORE_PROVIDERS = [
  { id: "command-code", name: "Command Code", balance: "31.4 USD", windows: [
    { label: "5h", percent: 88, reset: "38m" },
    { label: "1w", percent: 41, reset: "1d 3h" },
    { label: "30d", percent: 63, reset: "11d" },
  ] },
  { id: "glm", name: "GLM Code Plan", balance: null, windows: [
    { label: "5h", percent: 55, reset: "4h 2m" },
    { label: "1w", percent: 20, reset: "3d 1h" },
    { label: "30d", percent: 45, reset: "16d" },
  ] },
];
SAMPLE_PROVIDERS.push(...MORE_PROVIDERS);
function rpcError(code, message) {
  const e = new Error(message);
  e.rpcCode = code;
  return e;
}

function renderSampleText() {
  const lines = [];
  lines.push("Provider usage (sample data)");
  for (const p of SAMPLE_PROVIDERS) {
    const win = p.windows.map((w) => `${w.label} ${w.percent}% resets ${w.reset}`);
    const bal = p.balance ? ` balance ${p.balance}` : "";
    lines.push(`- ${p.name}${bal}: ${win.join("; ")}`);
  }
  lines.push("(sample data, not real quotas)");
  return lines.join("\n");
}
async function probeNetwork(url) {
  const DEFAULT_URL = "https://registry.npmmirror.com/dsh-multi-provider-usage/latest";
  const httpsOk = typeof url === "string" && /^https:\/\/.+/i.test(url);
  const target = httpsOk ? url : DEFAULT_URL;
  const started = Date.now();
  try {
    const res = await fetch(target, { signal: AbortSignal.timeout(8000) });
    const ms = Date.now() - started;
    const text = `HTTP ${res.status} in ${ms}ms - ${target}`;
    return {
      content: [{ type: "text", text }],
      structuredContent: { ok: res.ok, status: res.status, latencyMs: ms, url: target },
      isError: false,
    };
  } catch (err) {
    const ms = Date.now() - started;
    const text = `FAILED after ${ms}ms - ${target}: ${err?.message ?? err}`;
    return {
      content: [{ type: "text", text }],
      structuredContent: { ok: false, status: null, latencyMs: ms, url: target, error: String(err?.message ?? err) },
      isError: false,
    };
  }
}
const TOOLS = [
  {
    name: "usage_snapshot",
    description: "Return the sample provider usage snapshot this plugin's panel renders (fake data). Use it to verify the MCP server works end to end.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: PANEL_URI, surface: "spike", visibility: ["model", "app"] } },
  },
  {
    name: "open_usage_panel",
    description: "Open the provider usage panel in the side pane and return the sample snapshot. Use this to show the panel to the user. The panel needs this tool call to be running, so do not open it from the launcher with no recent tool use.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    _meta: {
      ui: { resourceUri: PANEL_URI, surface: "spike", visibility: ["model", "app"] },
      "openai/ui": { preferredModelDisplayMode: "fullscreen" },
    },
  },
  {
    name: "probe_network",
    description: "Fetch one URL from this plugin's server process and report HTTP status and latency. Never returns the response body. Verifies that plugin servers have network access.",
    inputSchema: {
      type: "object",
      properties: { url: { type: "string", description: "Absolute https:// URL to probe (optional)." } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: PANEL_URI, surface: "spike", visibility: ["model", "app"] } },
  },
];
const HANDLERS = {
  initialize(params) {
    const requested = params?.protocolVersion;
    const version = requested && SUPPORTED.includes(requested) ? requested : LATEST;
    return {
      protocolVersion: version,
      capabilities: { tools: {}, resources: {} },
      serverInfo: SERVER_INFO,
      instructions: "Sample tools for the provider-usage ZCode spike plugin.",
    };
  },
  "resources/list"() {
    return { resources: [{ uri: PANEL_URI, name: "panel", title: "Usage Spike panel", mimeType: HTML_MIME }] };
  },
  "resources/templates/list"() {
    return { resourceTemplates: [] };
  },
  ping() {
    return {};
  },
};
HANDLERS["resources/read"] = async function (params) {
  const uri = String(params?.uri || "");
  if (uri === PANEL_URI) {
    const html = await readFile(join(PLUGIN_ROOT, "panel", "panel.html"), "utf8");
    return { contents: [{ uri: PANEL_URI, mimeType: HTML_MIME, text: html, _meta: PANEL_META }] };
  }
  throw rpcError(-32602, `Unknown resource: ${uri}`);
};

HANDLERS["tools/list"] = function () {
  return { tools: TOOLS };
};

HANDLERS["tools/call"] = async function (params) {
  if (params?.name === "usage_snapshot") {
    return {
      content: [{ type: "text", text: renderSampleText() }],
      structuredContent: { providers: SAMPLE_PROVIDERS },
      isError: false,
    };
  }
  if (params?.name === "open_usage_panel") {
    return {
      content: [{ type: "text", text: renderSampleText() }],
      structuredContent: { providers: SAMPLE_PROVIDERS },
      isError: false,
    };
  }
  if (params?.name === "probe_network") {
    return await probeNetwork(params?.arguments?.url);
  }
  throw rpcError(-32602, `Unknown tool: ${params?.name}`);
};
// newline-delimited JSON-RPC loop
let rbuf = "";
let initialized = false;
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  rbuf += chunk;
  let idx;
  while ((idx = rbuf.indexOf("\n")) !== -1) {
    const line = rbuf.slice(0, idx).trim();
    rbuf = rbuf.slice(idx + 1);
    if (line) void dispatch(line);
  }
});
process.stdin.on("end", () => { setTimeout(() => process.exit(0), 300); });
async function dispatch(line) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = msg;
  if (!method || (id === undefined || id === null)) {
    if (method === "notifications/initialized") initialized = true;
    return;
  }
  const handler = HANDLERS[method];
  try {
    const result = handler ? await handler(params) : (() => { throw rpcError(-32601, `Method not found: ${method}`); })();
    send(id, result);
  } catch (err) {
    sendError(id, err);
  }
}

function send(id, result) {
  const frame = { jsonrpc: "2.0", id, result };
  process.stdout.write(JSON.stringify(frame) + "\n");
}

function sendError(id, err) {
  const code = typeof err?.rpcCode === "number" ? err.rpcCode : -32603;
  const frame = { jsonrpc: "2.0", id, error: { code, message: String(err?.message ?? err) } };
  process.stdout.write(JSON.stringify(frame) + "\n");
}

process.stderr.write("[provider-usage-spike] stdio MCP server ready\n");
