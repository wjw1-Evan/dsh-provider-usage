// Single-process test runner.
//
// `node --test test/` spawns one child per file; some Windows sandboxes deny
// that spawn (EPERM). Importing the files in one process registers every
// `node:test` case and runs them without spawning.
import "./config.test.mjs";
import "./version.test.mjs";
import "./update-state.test.mjs";
import "./providers-parse.test.mjs";
import "./providers-command-code.test.mjs";
import "./providers-glm.test.mjs";
import "./providers-kimi.test.mjs";
import "./providers-minimax.test.mjs";
import "./providers-opencode-usage.test.mjs";
import "./providers-opencode-balance.test.mjs";
import "./providers-opencode-guards.test.mjs";
import "./glm-auto-redeem.test.mjs";
import "./usage.test.mjs";
import "./usage-swr.test.mjs";
import "./settings.test.mjs";
import "./fiber.test.mjs";
import "./failover.test.mjs";
import "./deepseek-account.test.mjs";
import "./failover-balance.test.mjs";
import "./failover-edge-stream.test.mjs";
import "./failover-edge-health.test.mjs";
import "./failover-edge-chain.test.mjs";
import "./failover-health-backoff.test.mjs";
import "./failover-health-state.test.mjs";
import "./failover-persistence.test.mjs";
import "./failover-route.test.mjs";
import "./failover-sync.test.mjs";
import "./failover-concurrent.test.mjs";
import "./client-bundle.test.mjs";
import "./client-render-cards.test.mjs";
import "./client-render-balance.test.mjs";
import "./client-render-tokens.test.mjs";
import "./client-settings.test.mjs";
import "./client-peaks.test.mjs";
import "./client-poll.test.mjs";
import "./client-update.test.mjs";
import "./client-min.test.mjs";
import "./desktop-config.test.mjs";
import "./desktop-update.test.mjs";
import "./desktop-usage.test.mjs";
import "./desktop-server.test.mjs";
import "./desktop-install.test.mjs";
import "./desktop-build.test.mjs";
import "./desktop-cli.test.mjs";
import "./desktop-macos.test.mjs";
import "./desktop-ui.test.mjs";
import "./ui-scale.test.mjs";
import "./session.test.mjs";
