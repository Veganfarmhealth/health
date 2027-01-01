/* B-09 professional milestones: genuine isolated GoTrue, RLS, review audit. */
const assert=require("node:assert/strict"),{randomUUID}=require("node:crypto"),{execFileSync}=require("node:child_process");
const {upgradeToAal2}=require("./admin-aal2-fixture.cjs");
const root="http://127.0.0.1:54321",anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,"Disposable local Supabase credentials required");
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error("Hosted QA forbidden");
let count=0;function pass(n,test){assert.ok(test,n);count++;console.log("PASS B09 verification "+n)}
async function api(path,method="GET",body,token=anon){
 const r=await fetch(root+path,{method,headers:{apikey:anon,Authorization:"Bearer "+token,Prefer:"return=representation",...(body===undefined?{}:{"Content-Type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status};
}
const rpc=(n,args,token)=>api("/rest/v1/rpc/"+n,"POST",args,token);
async function user(label){
 const email="qa-b09-review-"+label+"-"+randomUUID()+"@example.invalid",password=randomUUID()+randomUUID();
 const made=await api("/auth/v1/admin/users","POST",{email,password,email_confirm:true},service);assert.ok(made.ok&&made.data?.id);
 const login=await api("/auth/v1/token?grant_type=password","POST",{email,password});assert.ok(login.ok&&login.data?.access_token);
 return{id:made.data.id,token:login.data.access_token,email,password};
}
const specimen=(who,reg)=>({
 applicant_id:who.id,requested_role:"veterinarian",professional_name:"Synthetic QA Applicant",
 registration_number:reg,registration_authority:"Synthetic QA Council",
 clinic_name:"Synthetic QA Clinic",city:"Mumbai",state:"Maharashtra",pin_code:"400001"
});
(async()=>{
 const [admin,owner,other,duplicate]=await Promise.all(["admin","owner","other","duplicate"].map(user));
 assert.ok((await api("/rest/v1/admin_users","POST",{user_id:admin.id},service)).ok);
 const registration="B09-"+randomUUID();
 const ownerApp=await api("/rest/v1/professional_onboarding_applications?select=id,status","POST",specimen(owner,registration),owner.token);
 pass("applicant creates persisted private application",ownerApp.ok&&ownerApp.data?.[0]?.status==="pending");
 const id=ownerApp.data[0].id;
 const ownerProgress=await rpc("my_professional_verification_stages",{p_application:id},owner.token);
 pass("applicant sees four independent not-reviewed milestones",ownerProgress.ok&&ownerProgress.data.length===4&&ownerProgress.data.every(s=>s.state==="not_reviewed"));
 pass("another applicant denied owner progress",!(await rpc("my_professional_verification_stages",{p_application:id},other.token)).ok);
 pass("unauthenticated actor denied private progress",!(await rpc("my_professional_verification_stages",{p_application:id},anon)).ok);
 pass("nonadmin cannot review identity",!(await rpc("record_professional_verification_stage",
 {p_application:id,p_stage:"identity",p_state:"verified",p_evidence:"Synthetic QA evidence reference 12345",p_reason:"Unauthorized synthetic QA reviewer"},other.token)).ok);
 pass("applicant cannot review own stages",!(await rpc("record_professional_verification_stage",
 {p_application:id,p_stage:"identity",p_state:"verified",p_evidence:"Synthetic QA evidence reference 12345",p_reason:"Attempted self-review forbidden"},owner.token)).ok);
 pass("verified decision without substantive evidence rejected",!(await rpc("record_professional_verification_stage",
 {p_application:id,p_stage:"identity",p_state:"verified",p_evidence:"",p_reason:"Independently recorded QA review"},admin.token)).ok);
 const evidence="Synthetic disposable QA verified reviewer citation 555";
 const needs=await rpc("record_professional_verification_stage",{
  p_application:id,p_stage:"identity",p_state:"needs_evidence",p_evidence:"",p_reason:"Additional supporting identity evidence required"},admin.token);
 pass("administrator records needs-evidence stage",needs.ok&&needs.data===true);
 const visible=await rpc("my_professional_verification_stages",{p_application:id},owner.token);
 pass("applicant sees changed review status",visible.ok&&visible.data.find(s=>s.stage==="identity").state==="needs_evidence");
 pass("applicant status never leaks private evidence/reason",!JSON.stringify(visible.data).includes("Additional supporting"));
 const adminStages=await rpc("admin_professional_verification_stages",{p_application:id},admin.token);
 pass("authorized administrator sees reviewer and private reason",adminStages.ok&&adminStages.data.find(s=>s.stage==="identity").reviewed_by===admin.id);
 pass("nonadministrator cannot query private reviewer notes",!(await rpc("admin_professional_verification_stages",{p_application:id},other.token)).ok);
 const confirmed=await rpc("record_professional_verification_stage",{
  p_application:id,p_stage:"identity",p_state:"verified",p_evidence:evidence,
  p_reason:"Synthetic independent review done in disposable database"},admin.token);
 pass("reviewer can record evidence-linked identity milestone",confirmed.ok&&confirmed.data===true);
 const second=await api("/rest/v1/professional_onboarding_applications?select=id,status","POST",specimen(duplicate,registration),duplicate.token);
 pass("second applicant may submit conflicting credential for independent review",second.ok&&second.data.length===1);
 const conflict=await rpc("record_professional_verification_stage",{
  p_application:second.data[0].id,p_stage:"registration",p_state:"verified",p_evidence:evidence,
  p_reason:"Must not clear exact registration reuse without senior decision"},admin.token);
 pass("unresolved duplicate registration blocked from verified stage",!conflict.ok);
 const regGood=await rpc("record_professional_verification_stage",{
  p_application:id,p_stage:"registration",p_state:"verified",p_evidence:evidence,
  p_reason:"QA registration check attested independently for synthetic data"},admin.token);
 pass("unflagged registration review can be independently recorded",regGood.ok&&regGood.data===true);
 const clinic=await rpc("record_professional_verification_stage",{
  p_application:id,p_stage:"clinic",p_state:"verified",p_evidence:evidence,
  p_reason:"Cannot claim nonexistent QA clinic verified"},admin.token);
 pass("nonexistent clinic cannot be marked independently verified",!clinic.ok);
 const qualified=await rpc("record_professional_verification_stage",{
  p_application:id,p_stage:"qualifications",p_state:"verified",p_evidence:evidence,
  p_reason:"Synthetic qualification evidence for QA only"},admin.token);
 pass("qualification stage can be reviewed independently",qualified.ok&&qualified.data===true);
 const approved=await rpc("review_professional_onboarding",{
  p_application_id:id,p_decision:"approved",p_review_note:"QA independent decision without automatic staff activation"},admin.token);
 pass("application review remains separate from credential stages",approved.ok&&approved.data===true);
 const staff=await api("/rest/v1/vetnow_staff?select=user_id&user_id=eq."+owner.id,"GET",undefined,service);
 pass("approved application creates no professional clinic membership",staff.ok&&staff.data.length===0);
 const direct=await api("/rest/v1/professional_verification_stages?select=*","GET",undefined,owner.token);
 pass("private verification evidence not accessible as public REST rows",!direct.ok);
 const sql="select count(*)::integer from health_private.professional_verification_audit where application_id='"+id+"'";
 const output=execFileSync("psql",["-X","-A","-t","-h","127.0.0.1","-p","54322","-U","postgres","-d","postgres","-c",sql],{env:{...process.env,PGPASSWORD:"postgres"},encoding:"utf8"});
 pass("each change recorded in immutable private audit",Number(output.trim())>=4);
 await upgradeToAal2(admin,anon);
 const suspended=await rpc("decide_health_account_enforcement",{
  p_target_user:owner.id,p_new_status:"suspended",p_reason:"Synthetic QA restriction for current application JWT"},admin.token);
 assert.ok(suspended.ok);
 pass("suspended existing token cannot retrieve professional milestones",!(await rpc("my_professional_verification_stages",{p_application:id},owner.token)).ok);
 const after=await rpc("admin_professional_verification_stages",{p_application:id},admin.token);
 pass("account suspension preserves independent stage history",after.ok&&after.data.length===4);
 console.log("B09 PROFESSIONAL VERIFICATION "+count+" PASS disposable Auth and audit");
})().catch(err=>{console.error("FAIL B09 verification "+String(err.stack||err));process.exitCode=1});
