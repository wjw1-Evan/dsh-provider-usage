# provider-usage-spike

Feasibility spike for the ZCode edition of dsh-multi-provider-usage.

- `panel/panel.html` — side-pane panel (MCP App, `ui://provider-usage-spike/panel.html`).
  The official MCP ext-apps SDK is bundled and inlined; it connects to the host
  bridge, calls the `usage_snapshot` tool and renders sample quota bars. Without
  a host bridge (plain browser) it renders a fallback line.
- `server/server.mjs` — zero-dependency MCP stdio server, newline-delimited
  JSON-RPC. Serves the panel resource and three tools: `open_usage_panel`
  (opens the panel through the host, has `openai/ui` display-mode metadata),
  `usage_snapshot` (the data the panel renders) and `probe_network` (network
  check). All are visible to model + panel.

Important host behavior: ZCode only opens a plugin panel while an MCP
connection lease for its server is alive. A lease exists during/after tool use
and is dropped when the session goes idle, so open the panel by asking the
model to call `open_usage_panel` (or call a tool first, then use the launcher).
Opening from the launcher with no recent tool use shows
"MCP App connection is unavailable" — that is the host refusing before the
panel loads, not a panel bug.

Working entry points (verified in ZCode 4.0.0):

- `/provider-usage` (this plugin's command) — the model calls
  `open_usage_panel`, the panel opens in the side pane and pulls data through
  the bridge. This is the canonical path.
- Ask in chat: "用 open_usage_panel 打开用量面板".
- The side-pane launcher works only while a lease is warm (shortly after a
  tool call in the same session).

Manual smoke test:
  printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"manual","version":"0"}}}' '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | node server/server.mjs

Install via the local marketplace at `../../plugins/marketplace.json`.
