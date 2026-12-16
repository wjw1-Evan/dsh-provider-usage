// One-off audit: exercise the automatic route ranking in lib/failover/routes.js
// across the rules documented in docs/failover.md section 4.
import { autoChainFor } from "../lib/failover/routes.js";

const R = (provider, model) => ({ provider, model });
const label = (chain) => chain.map((route) => route.provider + "/" + route.model);
const cases = [];
const check = (name, expect, routes, primary, config = {}, options = {}) => {
	const got = label(autoChainFor(routes, primary, config, options));
	cases.push({ name, pass: JSON.stringify(got) === JSON.stringify(expect), got, expect });
};

// 1. An exact model name outranks a free model and a same-tier paid model.
check("同名模型最优先", ["paid/deepseek-v4.1-flash", "free/mystery:free", "tier/glm-5.3-flash"],
	[R("paid", "deepseek-v4.1-flash"), R("free", "mystery:free"), R("tier", "glm-5.3-flash")],
	{ provider: "opencode-go", model: "deepseek-v4.1-flash" });

// 2. Without an exact match, free outranks same-tier paid.
check("无同名时免费优先", ["free/mystery:free", "tier/glm-5.3-flash"],
	[R("free", "mystery:free"), R("tier", "glm-5.3-flash")],
	{ provider: "p0", model: "m1" });

// 3. The provider that just failed is never picked again.
check("排除同一服务商", ["p2/m2"],
	[R("p1", "other"), R("p2", "m2")],
	{ provider: "p1", model: "m1" });

// 4. Gateways sharing one subscription (zai / bigmodel / zai-coding-cn) are excluded together.
check("排除同一订阅（别名）", ["p2/other"],
	[R("zai", "glm-5.4"), R("bigmodel", "glm-4.7"), R("p2", "other")],
	{ provider: "zai-coding-cn", model: "glm-5" });

// 5. The allowlist restricts who may take over.
check("白名单限定", ["p2/m2"],
	[R("p2", "m2"), R("p3", "m3")],
	{ provider: "p1", model: "m1" }, { allowedProviders: ["p2"] });

// 6. A route the usage snapshot already reports as spent is dropped before the cap.
check("已被额度/健康阻断的线路不选", ["p3/m3"],
	[R("p2", "m2"), R("p3", "m3")],
	{ provider: "p1", model: "m1" }, {}, { blocked: (route) => route.provider === "p2" });

// 7. Each subscription contributes at most one free and one paid route.
check("一个订阅最多一条免费和一条收费线路", ["p2/m-free:free", "p2/m-paid", "p3/x"],
	[R("p2", "m-free:free"), R("p2", "m-paid"), R("p2", "other-paid"), R("p3", "x")],
	{ provider: "p0", model: "m1" });

// 8. The result is capped so one failure cannot walk an unbounded catalog.
check("最多 4 条", ["p1/a", "p2/b", "p3/c", "p4/d"],
	[R("p1", "a"), R("p2", "b"), R("p3", "c"), R("p4", "d"), R("p5", "e")],
	{ provider: "p0", model: "m1" });

// 9. Well-known provider order breaks an exact tie.
check("服务商优先级作平局", ["opencode-go/a", "command-code/b", "glm/c"],
	[R("glm", "c"), R("command-code", "b"), R("opencode-go", "a")],
	{ provider: "p0", model: "m1" });

// 10. Measured latency is the last tie-break before the route key.
check("延迟作最后平局", ["zzz/x", "aaa/x"],
	[R("aaa", "x"), R("zzz", "x")],
	{ provider: "p0", model: "m1" }, {}, { latency: (route) => route.provider === "zzz" ? 50 : 900 });

// 11. A free primary may fall back to the paid model of its own subscription.
check("免费主模型的收费同门可接管", ["p2/m-paid", "p3/other"],
	[R("p2", "m-paid"), R("p3", "other")],
	{ provider: "p2", model: "m-free:free" });

// 12. A provider prefix on the primary model is stripped before comparing names.
check("去掉 provider 前缀后同名", ["gw/deepseek-v4.1-flash", "other/glm-5.3-flash"],
	[R("gw", "deepseek-v4.1-flash"), R("other", "glm-5.3-flash")],
	{ provider: "opencode-go", model: "deepseek/deepseek-v4.1-flash" });

for (const entry of cases) {
	console.log(`${entry.pass ? "PASS" : "FAIL"}  ${entry.name}`);
	console.log(`      got:    ${JSON.stringify(entry.got)}`);
	if (!entry.pass) console.log(`      expect: ${JSON.stringify(entry.expect)}`);
}
const failed = cases.filter((entry) => !entry.pass).length;
console.log(`\n${cases.length - failed}/${cases.length} passed`);
if (failed > 0) process.exitCode = 1;
