// One-off audit: the same-name and free-model heuristics in lib/failover/routes.js.
import { autoChainFor, describeModel, isFreeModel } from "../lib/failover/routes.js";

const R = (provider, model) => ({ provider, model });
const label = (chain) => chain.map((route) => route.provider + "/" + route.model);
const cases = [];
const eq = (name, got, expect) => cases.push({ name, pass: JSON.stringify(got) === JSON.stringify(expect), got, expect });

// ---- exact-name matching (describeModel().base) ----
const base = (model) => describeModel(model).base;
eq("provider 前缀被去掉", base("deepseek/deepseek-v4.1-flash"), "deepseek-v4.1-flash");
eq("多级前缀只去掉最后一段", base("org/sub/deepseek-v4.1-flash"), "deepseek-v4.1-flash");
eq("大小写归一", base("DeepSeek-V4.1-Flash"), "deepseek-v4.1-flash");
eq("首尾空白归一", base("  deepseek-v4.1-flash  "), "deepseek-v4.1-flash");
eq("同名判定：前缀不影响", base("deepseek/deepseek-v4.1-flash") === base("deepseek-v4.1-flash"), true);
eq("同名判定：大小写不影响", base("DeepSeek-V4.1-Flash") === base("deepseek-v4.1-flash"), true);
eq("同名判定：分隔符不同则不等", base("deepseek-v4-1-flash") === base("deepseek-v4.1-flash"), false);
eq("同名判定：快照后缀不同则不等", base("deepseek-v4.1-flash-0715") === base("deepseek-v4.1-flash"), false);
eq("空模型名", base(""), "");
eq("null 模型名", base(null), "");
eq("只有斜杠", base("/"), "");
eq("斜杠结尾", base("org/"), "");

// ---- free-model detection ----
for (const model of ["mystery:free", "free-model", "model-free", "model_free", "model.free", "model/free", "free", "FREE", "stealth/crux-alpha:free", "claude-3:free-v2", "a:free:b", "free-tier"]) {
	eq(`免费: ${model}`, isFreeModel(model), true);
}
for (const model of ["freedom", "notfree", "freeform", "freemium", "free2", "cost", "", null, undefined]) {
	eq(`非免费: ${String(model)}`, isFreeModel(model), false);
}

// ---- family / tier description ----
const desc = (model) => describeModel(model);
eq("tier: flash", desc("deepseek-v4.1-flash").tier, "flash");
eq("tier: mini", desc("gpt-4o-mini").tier, "mini");
eq("tier: 无", desc("glm-5.4").tier, null);
eq("family: deepseek", desc("deepseek-v4.1-flash").family, "deepseek");
eq("family: glm", desc("glm-5.4").family, "glm");
eq("family: 纯数字回退 base", desc("4").family, "4");

// ---- end-to-end ranking ----
eq("同名（大小写/前缀不同）仍排第一",
	label(autoChainFor([R("free", "mystery:free"), R("paid", "DeepSeek-V4.1-Flash")], { provider: "opencode-go", model: "org/deepseek-v4.1-flash" })),
	["paid/DeepSeek-V4.1-Flash", "free/mystery:free"]);
eq("名字含 freedom 不算免费",
	label(autoChainFor([R("a", "freedom"), R("b", "mystery:free")], { provider: "p0", model: "m1" })),
	["b/mystery:free", "a/freedom"]);
eq("同模型免费版优先于收费版",
	label(autoChainFor([R("paid", "deepseek-v4.1-flash"), R("free", "deepseek-v4.1-flash:free")], { provider: "opencode-go", model: "deepseek-v4.1-flash" })),
	["free/deepseek-v4.1-flash:free", "paid/deepseek-v4.1-flash"]);

for (const entry of cases) {
	if (!entry.pass) console.log(`FAIL ${entry.name}: got ${JSON.stringify(entry.got)} expect ${JSON.stringify(entry.expect)}`);
}
const failed = cases.filter((entry) => !entry.pass).length;
console.log(`${cases.length - failed}/${cases.length} passed`);
if (failed > 0) process.exitCode = 1;
