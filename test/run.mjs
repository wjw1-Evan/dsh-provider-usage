// Single-process test runner.
//
// `node --test test/` spawns one child per file; some Windows sandboxes deny
// that spawn (EPERM). Importing the files in one process registers every
// `node:test` case and runs them without spawning.
import "./config.test.mjs";
import "./auto-update.test.mjs";
import "./providers.test.mjs";
import "./usage.test.mjs";
import "./usage-swr.test.mjs";
import "./settings.test.mjs";
import "./fiber.test.mjs";
import "./failover.test.mjs";
import "./failover-balance.test.mjs";
import "./failover-edge.test.mjs";
import "./failover-health.test.mjs";
import "./failover-persistence.test.mjs";
import "./failover-route.test.mjs";
import "./failover-sync.test.mjs";
import "./client.test.mjs";
import "./client-min.test.mjs";
import "./session.test.mjs";
import "./desktop-config.test.mjs";
import "./desktop-usage.test.mjs";
import "./desktop-server.test.mjs";
import "./desktop-install.test.mjs";
import "./desktop-build.test.mjs";
import "./desktop-cli.test.mjs";
import "./desktop-macos.test.mjs";
import "./desktop-ui.test.mjs";
