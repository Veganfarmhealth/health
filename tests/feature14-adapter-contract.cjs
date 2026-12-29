/* Feature 14: isolated contract tests; no hosted AI provider is enabled. */
const assert=require("node:assert/strict"),fs=require("node:fs");
const adapter=fs.readFileSync("supabase/functions/vet-assistant/adapter.ts","utf8");
const entry=fs.readFileSync("supabase/functions/vet-assistant/index.ts","utf8");
function pass(label,condition){assert.ok(condition,label);console.log("PASS AI adapter "+label)}
pass("rules-based fallback distinctly named",adapter.includes('status:"unavailable"')&&adapter.includes("Genuine AI inference is disabled"));
pass("emergency-first before provider call",adapter.indexOf("const first=triage(v)")<adapter.indexOf("adapter.infer("));
pass("consent required",adapter.includes("v.consent!==true"));
pass("species allowlist",adapter.includes("const SUPPORTED = new Set("));
pass("languages allowlist",adapter.includes('new Set(["en","hi","hinglish"])'));
pass("turn and message resource limits",adapter.includes("v.turns.length>8")&&adapter.includes("v.message.length>1800"));
pass("verified Auth user from server",entry.includes('"/auth/v1/user"')&&entry.includes("authenticated=false"));
pass("browser origin deny by default",entry.includes("allowed.includes(origin)")&&entry.includes("if(origin&&!validOrigin)"));
pass("no configured provider",entry.includes("await respond(intake)")&&!entry.includes("new OpenAI("));
pass("no clinical prescriptions by default",adapter.includes("vetSafeResponse")&&adapter.includes("PROHIBITED"));
console.log("AI ADAPTER STATIC CONTRACT TOTAL 10 PASSED; not inference or clinical certification");
