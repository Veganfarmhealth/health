/* A-10 + B-09: structural cross-team boundary contract.
 * Complements, never substitutes for, real local Supabase Auth/RLS tests.
 * Run on isolated integration candidate only.
 */
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const root=path.resolve(__dirname,"../..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
let checks=0;
function pass(name,condition){assert.ok(condition,name);checks++;console.log("PASS A10/B09 boundary "+name)}
const required=[
 "account.html","admin.html","pro.html",
 "support.html","admin-support.html","privacy-requests.html","admin-privacy-requests.html",
 "professional-onboarding.html","admin-professional-applications.html",
 "professional-clinical-scan.html","medical-timeline.html","admin-treatment-command.html",
 "assets/support-attachments.js","assets/professional-verification-stages.js",
 "supabase/functions/support-attachments/index.ts",
 "supabase/migrations/20261227029000_clinical_a_session_storage_gate.sql",
 "supabase/migrations/20261228071000_support_private_attachments.sql",
 "supabase/migrations/20261228074000_professional_verification_stages.sql",
 "supabase/migrations/20261228081000_professional_activation_stage_gate.sql"
];
for(const file of required)pass(file+" retained",fs.existsSync(path.join(root,file)));
const account=read("account.html"),admin=read("admin.html"),pro=read("pro.html");
pass("customer account connects to authenticated Support Centre",account.includes('href="support.html"'));
pass("customer account connects to private privacy requests",account.includes('href="privacy-requests.html"'));
pass("customer account retains appointment and medical history",account.includes('href="#appointments"')&&account.includes('href="#animals"')&&account.includes('id="medicalList"'));
pass("admin retains clinical national treatment link",admin.includes('href="admin-treatment-command.html"'));
pass("admin adds restricted support and privacy links",admin.includes('href="admin-support.html"')&&admin.includes('href="admin-privacy-requests.html"'));
pass("professional portal retains onboarding entry",pro.includes('href="professional-onboarding.html"'));
const support=read("supabase/migrations/20261228071000_support_private_attachments.sql");
const medical=read("supabase/migrations/20261227029000_clinical_a_session_storage_gate.sql");
const stages=read("supabase/migrations/20261228074000_professional_verification_stages.sql");
const activation=read("supabase/migrations/20261228081000_professional_activation_stage_gate.sql");
const edge=read("supabase/functions/support-attachments/index.ts");
pass("dedicated support private bucket exists",support.includes("'vfh-support-private'")&&support.includes("public=false"));
pass("support attachments remain quarantined before malware screening",support.includes("'quarantined'")&&edge.includes('state:"quarantined"'));
pass("support gate checks current GoTrue session and account enforcement",support.includes("health_support_session_current")&&support.includes("health_account_usable()"));
pass("support service role operations explicitly deny public execution",support.includes("grant execute on function public.service_reserve_health_support_attachment")&&support.includes(" to service_role;"));
pass("support backend verifies PDF/JPEG/PNG bytes rather than trusting browser",edge.includes("verifyType(bytes)")&&edge.includes("crypto.subtle.digest"));
pass("support Edge exposes no direct public or signed URL generation",!edge.includes(".getPublicUrl(")&&!edge.includes(".createSignedUrl("));
pass("clinical secure session gate remains in merged tree",medical.includes("session")&&medical.includes("storage"));
pass("professional verification uses private evidence-backed decision",stages.includes("record_professional_verification_stage")&&stages.includes("evidence_required_when_verified"));
pass("approval cannot by itself activate professional access",activation.includes("All four independent verification stages")&&activation.includes("is_reviewed_verified_professional"));
const combined=read(".github/workflows/a10-b09-integration-qa.yml");
const match=combined.match(/for file in ([^\n]+); do/);
assert.ok(match,"Combined historical migration replay list must exist");
const names=match[1].split(" ");
pass("combined migrations have no duplicates",new Set(names).size===names.length);
pass("combined migrations sorted into deterministic replay order",names.join("\n")===names.slice().sort().join("\n"));
for(const f of names)pass("migration included and present "+f,fs.existsSync(path.join(root,"supabase/migrations",f)));
pass("A10 treatment and B09 activation migrations both included",names.includes("20261227031000_a10_treatment_completion_reporting.sql")&&names.includes("20261228081000_professional_activation_stage_gate.sql"));
pass("QA keeps clinical appointment, support Storage and professional browser journeys",
 combined.includes("clinical-a10-doctor-treatment.cjs")&&combined.includes("b09-support-attachments.cjs")&&combined.includes("b09-services-browser.cjs"));
console.log("A10+B09 CROSS-TEAM BOUNDARY "+checks+" PASS (static contract only; not production certification)");
