/* A-11: disposable local GoTrue + PostgREST authorization, never hosted data. */
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Refusing hosted clinical QA');
let passed=0;function pass(name,condition){assert.ok(condition,name);console.log('PASS A11 '+name);passed++}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){
 const email='qa-a11-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok,'Create synthetic '+label);
 const session=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(session.ok&&session.data?.access_token);
 return{id:u.data.id,email,password,token:session.data.access_token};
}
(async()=>{
 const [owner,vet,outsider,admin]=await Promise.all(['owner','vet','outsider','admin'].map(user));
 const adm=await req('/rest/v1/admin_users','POST',{user_id:admin.id},service);
 assert.ok(adm.ok,'Synthetic administrator provisioned');
 await upgradeToAal2(admin,anon);
 const now=new Date().toISOString();
 const clinic=await req('/rest/v1/clinics?select=id','POST',{
 name:'A11 Synthetic Clinical',doctor_details:'QA only',address:'Synthetic Road',
 city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
 latitude:19.076,longitude:72.877,consultation_fee_paise:0,services:['consultation'],
 species:['Dog'],doctor_name:'QA vet',registration_number:'QA-A11-NO-REAL-CREDENTIAL',
 registration_authority:'QA Test Council',identity_checked_at:now,registration_checked_at:now,
 qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true},service);
 assert.ok(clinic.ok&&clinic.data?.length===1,JSON.stringify(clinic.data));const clinicId=clinic.data[0].id;
 const animal=await req('/rest/v1/customer_animals?select=id','POST',{name:'QA recovering dog',species:'Dog'},owner.token);
 assert.ok(animal.ok&&animal.data?.length===1);const animalId=animal.data[0].id;
 const start=new Date(Date.now()+120000).toISOString();
 const slot=await req('/rest/v1/vetnow_slots?select=id','POST',{
 clinic_id:clinicId,starts_at:start,ends_at:new Date(Date.now()+1800000).toISOString(),capacity:3,is_open:true},service);
 assert.ok(slot.ok&&slot.data?.length===1,JSON.stringify(slot.data));
 const booking=await req('/rest/v1/appointment_requests?select=id','POST',{
 user_id:owner.id,clinic_id:clinicId,slot_id:slot.data[0].id,
 animal_id:animalId,animal_name:'QA recovering dog',
 reason:'Synthetic test appointment',requested_at:start},owner.token);
 assert.ok(booking.ok&&booking.data?.length===1,JSON.stringify(booking.data));
 // Only synthetic fixture dependencies are seeded by test service role;
 // the actual A-11 owner and clinician RPCs below use genuine individual JWTs.
 const timeline=await req('/rest/v1/animal_clinical_timeline?select=id','POST',{
 animal_id:animalId,clinic_id:clinicId,author_vet_id:vet.id,
 encounter_kind:'treatment',clinical_note:'Synthetic verified treating veterinarian case'},service);
 assert.ok(timeline.ok&&timeline.data?.length===1,JSON.stringify(timeline.data));
 const completion=await req('/rest/v1/vfh_treatment_completions?select=id','POST',{
 appointment_id:booking.data[0].id,animal_id:animalId,clinic_id:clinicId,doctor_id:vet.id,
 clinical_entry_id:timeline.data[0].id,
 diagnosis:'Synthetic diagnosis not real medical advice',treatment_performed:'Synthetic intervention in disposable testing only',
 outcome:'follow_up_required',follow_up_at:new Date(Date.now()+86400000).toISOString(),
 itemized_bill:[{label:'QA only',amount_paise:'0'}],total_charge_paise:0},service);
 assert.ok(completion.ok&&completion.data?.length===1,JSON.stringify(completion.data));const treatmentId=completion.data[0].id;
 const args={p_treatment:treatmentId,p_appetite:'reduced',p_activity:'normal',p_observation:'QA owner reports synthetic reduced appetite and normal mobility.'};
 pass('anonymous cannot report medical follow-up',!(await rpc('vfh_submit_treatment_followup',args,anon)).ok);
 pass('outsider cannot forge animal owner follow-up',!(await rpc('vfh_submit_treatment_followup',args,outsider.token)).ok);
 pass('treating veterinarian cannot forge owner observation',!(await rpc('vfh_submit_treatment_followup',args,vet.token)).ok);
 pass('invalid appetite rejected',!(await rpc('vfh_submit_treatment_followup',{...args,p_appetite:'magically_cured'},owner.token)).ok);
 const submitted=await rpc('vfh_submit_treatment_followup',args,owner.token);
 pass('current owner submits private recovery check-in',submitted.ok&&/^[0-9a-f-]{36}$/.test(submitted.data));
 pass('duplicate same-day observation blocked',!(await rpc('vfh_submit_treatment_followup',args,owner.token)).ok);
 const mine=await rpc('vfh_my_treatment_followups',{},owner.token);
 pass('owner sees own treatment and observation',mine.ok&&mine.data?.some(t=>t.treatment_id===treatmentId&&t.checkins?.some(c=>c.id===submitted.data)));
 pass('one check-in per day disables same-day owner submission form',mine.ok&&mine.data?.some(t=>t.treatment_id===treatmentId&&t.can_submit===false));
 const foreign=await rpc('vfh_my_treatment_followups',{},outsider.token);
 pass('foreign account cannot enumerate observations',foreign.ok&&foreign.data?.length===0);
 const direct=await req('/rest/v1/vfh_treatment_followup_checkins?select=*','GET',undefined,owner.token);
 pass('owner cannot bypass narrow RPC for private rows',!direct.ok);
 pass('unverified treating identity denied follow-up review',
  !(await rpc('vfh_review_treatment_followup',{p_checkin:submitted.data,p_needs_followup:false,p_note:'QA veterinarian private review details'},vet.token)).ok);
 pass('unrelated customer cannot review check-in',
  !(await rpc('vfh_review_treatment_followup',{p_checkin:submitted.data,p_needs_followup:true,p_note:'Fake unauthorized clinical opinion'},outsider.token)).ok);
 // Provision ONLY synthetic fully verified professional records as disposable fixtures.
 // No hosted credential verification is inferred from this fixture.
 const app=await req('/rest/v1/professional_onboarding_applications?select=id','POST',{
  applicant_id:vet.id,requested_role:'veterinarian',professional_name:'Synthetic QA Treating Veterinarian',
  registration_number:'QA-A11-NO-REAL-CREDENTIAL',registration_authority:'QA Test Council',
  clinic_name:'A11 Synthetic Clinical',city:'Mumbai',state:'Maharashtra',pin_code:'400001',
  status:'approved',reviewed_by:admin.id,reviewed_at:now,
  review_note:'Independent synthetic QA review record for disposable local test'},service);
 assert.ok(app.ok&&app.data?.length===1,'Synthetic independently reviewed application fixture');
 const id=app.data[0].id;
 const four=await req('/rest/v1/professional_verification_stages','POST',
  ['identity','registration','qualifications','clinic'].map(stage=>({
   application_id:id,stage,state:'verified',reviewed_by:admin.id,
   evidence_reference:'Synthetic QA evidence only: '+stage,
   private_reason:'Simulated independent '+stage+' verification for disposable testing'})),service);
 assert.ok(four.ok,'Four synthetic credential milestones stored as fixture');
 const membership=await req('/rest/v1/vetnow_staff','POST',{
  clinic_id:clinicId,user_id:vet.id,professional_role:'veterinarian'},service);
 assert.ok(membership.ok,'Synthetic verified vet membership fixture');
 const consent=await rpc('authorize_animal_clinical_care',{
  p_animal:animalId,p_clinic:clinicId,p_hours:1},owner.token);
 pass('owner grants time-limited care consent to clinic',consent.ok&&/^[0-9a-f-]{36}$/.test(consent.data));
 const doctorInbox=await rpc('vfh_my_clinical_followup_inbox',{},vet.token);
 pass('fully verified treating veterinarian sees consent-bound check-in',
  doctorInbox.ok&&doctorInbox.data?.some(x=>x.id===submitted.data));
 const review=await rpc('vfh_review_treatment_followup',{
  p_checkin:submitted.data,p_needs_followup:true,p_note:'Synthetic veterinarian advises further assessment'},vet.token);
 pass('assigned fully verified clinician reviews private follow-up',review.ok&&review.data===true);
 pass('review cannot be overwritten',
  !(await rpc('vfh_review_treatment_followup',{
   p_checkin:submitted.data,p_needs_followup:false,p_note:'Attempt to change final review'},vet.token)).ok);
 const reviewed=await rpc('vfh_my_treatment_followups',{},owner.token);
 pass('owner sees clinician review and follow-up status',
  reviewed.ok&&reviewed.data?.some(x=>x.treatment_id===treatmentId&&x.checkins?.some(c=>c.id===submitted.data&&c.review_state==='followup_advised')));
 const revoked=await rpc('revoke_animal_clinical_care',{p_consent:consent.data},owner.token);
 pass('owner may immediately revoke clinician access',revoked.ok&&revoked.data===true);
 const afterRevoke=await rpc('vfh_my_clinical_followup_inbox',{},vet.token);
 pass('revoked treating veterinarian loses private check-in inbox',
  afterRevoke.ok&&afterRevoke.data?.length===0);
 const otherInbox=await rpc('vfh_my_clinical_followup_inbox',{},outsider.token);
 pass('unrelated account has empty clinician inbox',otherInbox.ok&&otherInbox.data?.length===0);
 const enforcement=await rpc('decide_health_account_enforcement',{p_target_user:owner.id,p_new_status:'suspended',p_reason:'Synthetic QA account suspended for existing-session gate'},admin.token);
 pass('administrator can suspend synthetic patient account',enforcement.ok&&enforcement.data===true);
 pass('suspended JWT cannot submit another observation',
  !(await rpc('vfh_submit_treatment_followup',{...args,p_observation:'Synthetic recheck after account suspension'},owner.token)).ok);
 const restricted=await rpc('vfh_my_treatment_followups',{},owner.token);
 pass('suspended JWT cannot retrieve private follow-up history',restricted.ok&&restricted.data.length===0);
 console.log('A11 RECOVERY QA '+passed+' PASSED using local GoTrue and PostgreSQL');
})().catch(e=>{console.error('FAIL A11 '+String(e.stack||e));process.exitCode=1});
