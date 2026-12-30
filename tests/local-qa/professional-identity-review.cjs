/* B-05 identity review: genuine disposable Auth, exact license reuse and senior-only decisions. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Only disposable local credentials accepted');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted database prohibited');
let count=0;function pass(name,ok){assert.ok(ok,name);count++;console.log('PASS B05 identity review '+name)}
async function req(path,method='GET',body,token=anon){const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});let data;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status}}
const rpc=(name,body,token)=>req('/rest/v1/rpc/'+name,'POST',body,token);
async function make(label){const email='qa-identity-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const b=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(b.ok);
 return {id:a.data.id,email,token:b.data.access_token}}
(async()=>{
 const [admin,senior,vetA,vetB,outsider]=await Promise.all(['admin','senior','a','b','outsider'].map(make));
 assert.ok((await req('/rest/v1/admin_users','POST',[{user_id:admin.id},{user_id:senior.id}],service)).ok);
 execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres',
 '-c',"insert into health_private.senior_account_enforcers(user_id) values ('"+senior.id+"')"],{env:{...process.env,PGPASSWORD:'postgres'}});
 const reg='QA-B05-'+randomUUID();
 const application=(who,authority,number)=>req('/rest/v1/professional_onboarding_applications?select=id,applicant_id,status','POST',{
  applicant_id:who.id,requested_role:'veterinarian',professional_name:'Synthetic veterinary applicant',
  registration_number:number,registration_authority:authority,clinic_name:'Synthetic QA clinic',
  city:'Mumbai',state:'Maharashtra',pin_code:'400001'
 },who.token);
 const first=await application(vetA,'Synthetic Maharashtra Council',reg);
 pass('first independent professional application is accepted',first.ok&&first.data.length===1);
 const second=await application(vetB,'  synthetic   maharashtra council  ',' '+reg.toLowerCase()+' ');
 pass('second exact normalized professional credential submitted',second.ok&&second.data.length===1);
 const outsiderCases=await rpc('admin_professional_identity_cases',{p_status:'pending',p_offset:0},outsider.token);
 pass('ordinary user denied identity-review records',!outsiderCases.ok);
 pass('ordinary admin denied senior identity-review records',!(await rpc('admin_professional_identity_cases',{p_status:'pending',p_offset:0},admin.token)).ok);
 pass('anonymous user denied identity-review cases',!(await rpc('admin_professional_identity_cases',{},anon)).ok);
 const listing=await rpc('admin_professional_identity_cases',{p_status:'pending',p_offset:0},senior.token);
  const flag=listing.data?.cases?.find(item=>item.application_id===second.data[0].id);
  pass('senior admin sees the flagged reuse of this independently submitted license',listing.ok&&listing.data.total>=1&&!!flag);
 pass('identity review payload excludes actual registration authority and number',
  !JSON.stringify(listing.data).includes(reg)&&!JSON.stringify(listing.data).includes('Synthetic Maharashtra Council'));
 pass('ordinary user cannot accept identity-review case',
  !(await rpc('decide_professional_identity_case',{p_case_id:flag.case_id,p_decision:'not_duplicate',p_reason:'Unverified user decision is forbidden'},outsider.token)).ok);
 pass('ordinary administrator cannot clear exact registration conflict',
  !(await rpc('decide_professional_identity_case',{p_case_id:flag.case_id,p_decision:'not_duplicate',p_reason:'Senior review required to clear this match'},admin.token)).ok);
 const early=await rpc('review_professional_onboarding',{p_application_id:second.data[0].id,p_decision:'approved',p_review_note:'QA attempted approval without independent identity clearance'},admin.token);
 pass('exact license match blocks professional approval until senior review',!early.ok);
 const contactDenied=await rpc('senior_verified_contact_matches',{p_account:vetA.id},admin.token);
 pass('ordinary admin cannot obtain sensitive verified contact match results',!contactDenied.ok);
 const contacts=await rpc('senior_verified_contact_matches',{p_account:vetA.id},senior.token);
 pass('senior-only verified contact check returns no fabricated matches',contacts.ok&&Array.isArray(contacts.data.candidate_matches)&&contacts.data.candidate_matches.length===0);
 const review=await rpc('decide_professional_identity_case',{p_case_id:flag.case_id,p_decision:'needs_evidence',p_reason:'Further independent veterinary council evidence requested'},senior.token);
 pass('senior records further evidence requirement without banning applicant',review.ok&&review.data===true);
 const held=await rpc('review_professional_onboarding',{p_application_id:second.data[0].id,p_decision:'approved',p_review_note:'Evidence still missing so approval must fail'},admin.token);
 pass('needs-evidence status continues to block approval',!held.ok);
 const cleared=await rpc('decide_professional_identity_case',{p_case_id:flag.case_id,p_decision:'not_duplicate',p_reason:'Synthetic test: reviewed independent registrations and cleared match'},senior.token);
 pass('independent senior reviewer can document false-positive clearance',cleared.ok&&cleared.data===true);
 const approved=await rpc('review_professional_onboarding',{p_application_id:second.data[0].id,p_decision:'approved',p_review_note:'Independent senior identity-review clearance recorded'},admin.token);
 pass('onboarding review may proceed after documented identity clearance',approved.ok&&approved.data===true);
 const after=await rpc('admin_professional_identity_cases',{p_status:'not_duplicate',p_offset:0},senior.token);
 pass('final reviewer and status retained in private review list',after.ok&&after.data.cases.some(x=>x.case_id===flag.case_id&&x.reviewed_by===senior.id));
 const direct=await req('/rest/v1/professional_onboarding_applications?select=id&applicant_id=eq.'+vetB.id,'GET',undefined,outsider.token);
 pass('unrelated account cannot read flagged private application',direct.ok&&direct.data.length===0);
 const noRole=await req('/rest/v1/vetnow_staff?select=user_id&user_id=eq.'+vetB.id,'GET',undefined,service);
 pass('identity clearance and application approval do not grant clinic staff rights',noRole.ok&&noRole.data.length===0);
 console.log('B05 PROFESSIONAL IDENTITY SECURITY '+count+' PASS; no identity auto-ban');
})().catch(e=>{console.error('FAIL B05 identity review '+String(e.stack||e).replace(/[A-Za-z0-9_-]{60,}/g,'[REDACTED]'));process.exitCode=1});
