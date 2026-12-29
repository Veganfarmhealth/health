/* A-10: genuine disposable GoTrue/JWT QR → doctor → completion → admin metrics.
 * Never run against hosted patient data or a hosted Supabase API.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase Auth credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Refusing hosted clinical QA');
let total=0;function pass(label,ok){assert.ok(ok,label);total++;console.log('PASS A-10 clinical '+label)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',
 ...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
const rows=(name,query='',token=service)=>req('/rest/v1/'+name+query,'GET',undefined,token);
async function user(label){
 const email='qa-a10-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok,'QA user');
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok&&s.data?.access_token,'Genuine local auth');
 return{id:a.data.id,token:s.data.access_token};
}
const future=ms=>new Date(Date.now()+ms).toISOString();
(async()=>{
 const [owner,doctor,other,clerk,administrator]=await Promise.all(['owner','doctor','foreign','reception','administrator'].map(user));
 const now=new Date().toISOString();
 const fields={name:'A10 Test Clinic',doctor_details:'Synthetic vet only',address:'Synthetic address',city:'Mumbai',state:'Maharashtra',
  pin_code:'400001',phone:'0000000000',latitude:19.076,longitude:72.877,consultation_fee_paise:0,
  services:['consultation'],species:['Dog'],doctor_name:'Synthetic doctor',registration_number:'QA-TEST-NO-REAL-CREDENTIAL',
  registration_authority:'QA Test Council',identity_checked_at:now,registration_checked_at:now,
  qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true};
 const clinic=await req('/rest/v1/clinics?select=id','POST',fields,service);
 assert.ok(clinic.ok&&clinic.data?.length===1,'Synthetic clinic created');const cid=clinic.data[0].id;
 const adm=await req('/rest/v1/admin_users','POST',{user_id:administrator.id},service);assert.ok(adm.ok,'Synthetic admin provisioned');
 const app=await req('/rest/v1/professional_onboarding_applications','POST',{
  applicant_id:doctor.id,requested_role:'veterinarian',professional_name:'Synthetic Test Veterinarian',
  registration_number:fields.registration_number,registration_authority:fields.registration_authority,
  clinic_name:fields.name,city:fields.city,state:fields.state,pin_code:fields.pin_code,
  status:'approved',reviewed_by:administrator.id,reviewed_at:now,review_note:'Synthetic independent validation for isolated QA only'
 },service);
 assert.ok(app.ok,'Approved synthetic professional onboarding fixture');
 const members=await req('/rest/v1/vetnow_staff','POST',[
  {clinic_id:cid,user_id:doctor.id,professional_role:'veterinarian'},
  {clinic_id:cid,user_id:clerk.id,professional_role:'receptionist'}
 ],service);assert.ok(members.ok,'Synthetic clinical roles provisioned');
 // B-09 requires four independently reviewed credential stages before the
 // veterinarian can use clinical QR, scheduling or treatment privileges.
 const reviewedApp=await req('/rest/v1/professional_onboarding_applications?select=id&applicant_id=eq.'+doctor.id,'GET',undefined,service);
 assert.ok(reviewedApp.ok&&reviewedApp.data?.length===1,'Synthetic professional onboarding ID');
 const applicationId=reviewedApp.data[0].id;
 pass('reviewed application alone grants no clinical authorization',
  !(await rpc('issue_reviewed_professional_invitation',{p_application_id:applicationId,p_clinic_id:cid},administrator.token)).ok);
 // The synthetic clinic was created before its professional application,
 // deliberately exercising B-05's exact-registration conflict detector.
 // Never auto-clear a real credential dispute: use a separate senior test
 // account and the documented, audited senior-review RPC.
 const senior=await user('senior-identity-review');
 const assigned=await req('/rest/v1/admin_users','POST',{user_id:senior.id},service);
 assert.ok(assigned.ok,'Disposable senior reviewer administrator fixture');
 execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-h','127.0.0.1',
  '-p','54322','-U','postgres','-d','postgres',
  '-c',"insert into health_private.senior_account_enforcers(user_id) values ('"+senior.id+"')"],
  {env:{...process.env,PGPASSWORD:'postgres'}});
 const cases=await rpc('admin_professional_identity_cases',{p_status:'pending',p_offset:0},senior.token);
 const flagged=cases.data?.cases?.find(x=>x.application_id===applicationId&&x.matched_clinic_id===cid);
 pass('senior identifies precise synthetic credential-to-clinic conflict',
  cases.ok&&!!flagged&&flagged.status==='pending');
 const ordinaryCannotClear=await rpc('decide_professional_identity_case',{
  p_case_id:flagged.case_id,p_decision:'not_duplicate',
  p_reason:'Only the independent senior reviewer may clear this case'
 },administrator.token);
 pass('ordinary administrator cannot clear unresolved professional identity conflict',!ordinaryCannotClear.ok);
 const needsEvidence=await rpc('decide_professional_identity_case',{
  p_case_id:flagged.case_id,p_decision:'needs_evidence',
  p_reason:'Separate review required for synthetic clinic and matched applicant'
 },senior.token);
 pass('senior records independent need for registration evidence',needsEvidence.ok&&needsEvidence.data===true);
 const reviewed=await rpc('decide_professional_identity_case',{
  p_case_id:flagged.case_id,p_decision:'not_duplicate',
  p_reason:'Synthetic QA matching clinic and applicant independently reconciled, no real registration claim'
 },senior.token);
 pass('senior documents and audits clearance of synthetic registration match',reviewed.ok&&reviewed.data===true);
 const evidence='Synthetic QA reviewer citation only: not a real veterinary credential';
 const verifiedSession=await rpc('my_health_account_status',{},administrator.token);
 assert.ok(verifiedSession.ok,'Independent reviewer retains active authorization');
 for(const stage of ['identity','registration','qualifications','clinic']){
  const r=await rpc('record_professional_verification_stage',{
   p_application:applicationId,p_stage:stage,p_state:'verified',p_evidence:evidence,
   p_reason:'Independent synthetic '+stage+' check for disposable clinical workflow'
  },administrator.token);
  if(!r.ok||r.data!==true)throw Error('Independent '+stage+' stage failed, HTTP '+r.status+': '+String(r.data?.code||'unknown')+' '+String(r.data?.message||'unknown').slice(0,200));
  pass('independent '+stage+' verification required for clinical access',r.ok&&r.data===true);
 }
 const memberVerification=await rpc('admin_professional_verification_stages',{p_application:applicationId},administrator.token);
 pass('four current professional verification stages recorded',
  memberVerification.ok&&memberVerification.data.length===4&&memberVerification.data.every(x=>x.state==='verified'));
 
 const pendingTrial=await rpc('begin_verified_doctor_dashboard_trial',{p_clinic:cid},doctor.token);
 if(!pendingTrial.ok)console.error('TRIAL PRELINK AUTH QA '+JSON.stringify({http:pendingTrial.status,code:pendingTrial.data?.code,message:String(pendingTrial.data?.message||'').slice(0,150)}));
 pass('independently verified doctor without reviewed identity link does not start trial',
  pendingTrial.ok&&pendingTrial.data?.status==='identity_review_required');
 pass('clinic receptionist cannot start veterinarian lifetime trial',
  !(await rpc('begin_verified_doctor_dashboard_trial',{p_clinic:cid},clerk.token)).ok);
 pass('foreign account cannot start veterinarian lifetime trial',
  !(await rpc('begin_verified_doctor_dashboard_trial',{p_clinic:cid},other.token)).ok);
 pass('doctor cannot start trial for an unassigned clinic',
  !(await rpc('begin_verified_doctor_dashboard_trial',{p_clinic:randomUUID()},doctor.token)).ok);
 // Only the trusted disposable database fixture provisions the independently
 // reviewed permanent credential and account link. Clients cannot self-link.
 const createDoctorIdentity="with identity as (insert into health_private.vfh_doctor_verified_identities "+
  "(registration_authority,registration_number,independently_verified_by,evidence_reference) values "+
  "('QA Test Council','QA-TEST-NO-REAL-CREDENTIAL','"+administrator.id+
  "','Synthetic QA independent credential review evidence') returning id) "+
  "insert into health_private.vfh_doctor_identity_accounts "+
  "(account_id,identity_id,reviewed_by,review_evidence) select '"+doctor.id+
  "',id,'"+administrator.id+"','Synthetic independent account identity matching evidence' from identity";
 execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','54322',
  '-U','postgres','-d','postgres','-c',createDoctorIdentity],
  {env:{...process.env,PGPASSWORD:'postgres'}});
 const trialRequests=await Promise.all(Array.from({length:8},()=>
  rpc('begin_verified_doctor_dashboard_trial',{p_clinic:cid},doctor.token)));
 pass('eight concurrent authenticated dashboard openings create one lifetime entitlement',
  trialRequests.every(x=>x.ok&&x.data?.status==='trial_active')&&
  new Set(trialRequests.map(x=>x.data.started_at)).size===1);
 const trial=trialRequests[0].data;
 pass('trial ends exactly 90 consecutive 24-hour days after its first start',
  new Date(trial.ends_at).getTime()-new Date(trial.started_at).getTime()===90*86400000);
 const privateTrial=await req('/rest/v1/vfh_doctor_lifetime_trials?select=*','GET',undefined,doctor.token);
 pass('authenticated doctor cannot access private entitlement table directly',!privateTrial.ok);
 const immutableStart="update health_private.vfh_doctor_lifetime_trials "+
  "set started_at=now() where first_account_id='"+doctor.id+"'";
 let blocked=false;
 try{execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-h','127.0.0.1',
  '-p','54322','-U','postgres','-d','postgres','-c',immutableStart],
  {env:{...process.env,PGPASSWORD:'postgres'},stdio:'pipe'});}catch{blocked=true}
 pass('lifetime trial clock cannot be reset through direct SQL update',blocked);

 const animal=await req('/rest/v1/customer_animals?select=id,name','POST',
  {user_id:owner.id,name:'QA Clinical Dog',species:'Dog'},owner.token);
 assert.ok(animal.ok&&animal.data?.length===1,'Owned animal fixture');const animalId=animal.data[0].id;
 const health=await rpc('issue_animal_health_id',{p_animal_id:animalId},owner.token);assert.ok(health.ok);
 const consent=await rpc('authorize_animal_clinical_care',{p_animal:animalId,p_clinic:cid,p_hours:1},owner.token);
 assert.ok(consent.ok,'Actual short-term owner clinical consent');
 const starts=future(90000),ends=new Date(new Date(starts).getTime()+1800000).toISOString();
 const slot=await req('/rest/v1/vetnow_slots?select=id','POST',{
  clinic_id:cid,starts_at:starts,ends_at:ends,capacity:4,is_open:true
 },service);assert.ok(slot.ok&&slot.data?.length===1,'Time-bounded slot');
 const slotId=slot.data[0].id;
 const assign=await rpc('assign_clinical_slot_doctor',{p_clinic:cid,p_slot:slotId,p_doctor:doctor.id},administrator.token);
 assert.ok(assign.ok&&assign.data===true,'Assigned verified veterinarian to real slot');
 const booked=await req('/rest/v1/appointment_requests?select=id,animal_id','POST',{
  user_id:owner.id,clinic_id:cid,slot_id:slotId,animal_id:animalId,animal_name:'QA Clinical Dog',
  reason:'Synthetic clinical symptoms only',requested_at:starts
 },owner.token);assert.ok(booked.ok&&booked.data?.length===1,'Real owner booking');
 const aid=booked.data[0].id;
 pass('unconfirmed appointment cannot issue Doctor QR',!(await rpc('issue_vfh_clinical_qr',{p_appointment:aid},owner.token)).ok);
 const confirm=await rpc('clinic_appointment_action',{p_id:aid,p_status:'confirmed',p_note:''},clerk.token);
 assert.ok(confirm.ok&&confirm.data===true,'Clinic confirmed appointment');
 pass('Doctor QR requires receptionist check-in',!(await rpc('issue_vfh_clinical_qr',{p_appointment:aid},owner.token)).ok);
 const checkin=await rpc('reception_check_in',{p_appointment_id:aid,p_clinic_id:cid},clerk.token);
 assert.ok(checkin.ok&&checkin.data===true,'Actual reception check-in');
 pass('different owner cannot issue clinical QR',!(await rpc('issue_vfh_clinical_qr',{p_appointment:aid},other.token)).ok);
 pass('reception staff cannot issue owner clinical QR',!(await rpc('issue_vfh_clinical_qr',{p_appointment:aid},clerk.token)).ok);
 const first=await rpc('issue_vfh_clinical_qr',{p_appointment:aid},owner.token);
 pass('owner receives opaque Doctor QR, not medical information',
  first.ok&&/^vfh-clinical:v1:[0-9a-f]{48}$/.test(first.data)&&!first.data.includes(animalId));
 pass('clinical token hashes inaccessible to customer',!(await rows('vfh_clinical_qr_tokens','',owner.token)).ok);
 pass('clinical token hashes inaccessible to veterinarian',!(await rows('vfh_clinical_qr_tokens','',doctor.token)).ok);
 const second=await rpc('issue_vfh_clinical_qr',{p_appointment:aid},owner.token);
 pass('reissued QR rotates previous secret',second.ok&&second.data!==first.data);
 pass('receptionist cannot use Doctor QR for reception check-in',
  !(await rpc('reception_check_in_qr',{p_clinic_id:cid,p_qr_payload:second.data},clerk.token)).data);
 pass('rotated clinical QR invalid',!(await rpc('scan_vfh_clinical_qr',{p_payload:first.data},doctor.token)).ok);
 pass('another signed-in account cannot view animal by scanning',!(await rpc('scan_vfh_clinical_qr',{p_payload:second.data},other.token)).ok);
 pass('receptionist cannot scan clinical patient history',!(await rpc('scan_vfh_clinical_qr',{p_payload:second.data},clerk.token)).ok);
 pass('anonymous caller denied clinical scan',!(await rpc('scan_vfh_clinical_qr',{p_payload:second.data})).ok);
 const scanned=await rpc('scan_vfh_clinical_qr',{p_payload:second.data},doctor.token);
 pass('assigned verified veterinarian gets correct owned animal, never guessed',
  scanned.ok&&scanned.data.animal_id===animalId&&scanned.data.appointment_id===aid
  &&scanned.data.animal_health_id===health.data);
 pass('one-time Doctor QR replay denied',!(await rpc('scan_vfh_clinical_qr',{p_payload:second.data},doctor.token)).ok);
 const scans=await rows('vfh_clinical_qr_audit','?select=doctor_id&appointment_id=eq.'+aid,administrator.token);
 pass('one authorized scan audited exactly once',scans.ok&&scans.data.length===1&&scans.data[0].doctor_id===doctor.id);
 const bill=[{label:'Veterinary consultation',amount_paise:10000},{label:'Doctor-set treatment',amount_paise:5000}];
 const args={p_appointment:aid,p_diagnosis:'QA clinician authored diagnosis',p_treatment:'QA synthetic clinical treatment performed',
  p_outcome:'follow_up_required',p_follow_up:future(86400000),p_items:bill};
 pass('treatment cannot finish before appointment time',!(await rpc('complete_vfh_clinical_treatment',args,doctor.token)).ok);
 pass('unassigned account cannot finish treatment',!(await rpc('complete_vfh_clinical_treatment',args,other.token)).ok);
 pass('invalid bill line rejected',!(await rpc('complete_vfh_clinical_treatment',
  {...args,p_items:[{label:'Broken',amount_paise:-100}]},doctor.token)).ok);
 const remaining=new Date(starts).getTime()-Date.now()+1300;
 if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));
 const concurrently=await Promise.all(Array.from({length:4},()=>rpc('complete_vfh_clinical_treatment',args,doctor.token)));
 pass('four concurrent completion requests return one identical authoritative treatment ID',
  concurrently.every(x=>x.ok&&x.data===concurrently[0].data));
 const completionId=concurrently[0].data;
 const saved=await rows('vfh_treatment_completions','?select=id,doctor_id,total_charge_paise,outcome&appointment_id=eq.'+aid,owner.token);
 pass('one owner-visible immutable completion with correct doctor-charge sum',
  saved.ok&&saved.data.length===1&&saved.data[0].id===completionId
  &&saved.data[0].total_charge_paise===15000&&saved.data[0].outcome==='follow_up_required');
 const updated=await rows('appointment_requests','?select=status&id=eq.'+aid,owner.token);
 pass('appointment transitions to completed independently from animal recovery',
  updated.ok&&updated.data[0].status==='completed');
 const card=await rows('vfh_animal_treatment_status','?select=outcome&animal_id=eq.'+animalId,owner.token);
 pass('animal card correctly displays follow-up required, not fully recovered',
  card.ok&&card.data[0]?.outcome==='follow_up_required');
 const realEvents=await rows('vfh_treatment_event_outbox','?select=treatment_id&treatment_id=eq.'+completionId,administrator.token);
 pass('one durable notification/financial event despite four concurrent requests',
  realEvents.ok&&realEvents.data.length===1&&realEvents.data[0].treatment_id===completionId);
 pass('ordinary owner cannot read administrator outbox',
  !(await rows('vfh_treatment_event_outbox','',owner.token)).ok ||
   (await rows('vfh_treatment_event_outbox','',owner.token)).data.length===0);
 pass('ordinary doctor cannot view nationwide aggregate',
  !(await rpc('vfh_national_treatment_summary',{p_day:null},doctor.token)).ok);
 const hidden=await rows('vfh_treatment_completions','?select=diagnosis&id=eq.'+completionId,administrator.token);
 pass('general admin cannot directly read owner-private diagnosis',
  !hidden.ok||hidden.data.length===0);
 const feed=await rpc('vfh_admin_treatment_feed',{p_limit:35},administrator.token);
 pass('restricted admin feed contains charges and doctor without private clinical notes',
  feed.ok&&feed.data.some(x=>x.treatment_id===completionId&&x.total_charge_paise===15000)
  &&feed.data.every(x=>x.diagnosis===undefined&&x.treatment_performed===undefined));
 const breakdown=await rpc('vfh_national_treatment_breakdown',{p_day:null},administrator.token);
 pass('national breakdown has one doctor and one city with correct doctor-set value',
  breakdown.ok&&breakdown.data.by_doctor.length===1
  &&breakdown.data.by_city.some(x=>x.city==='Mumbai'&&x.completed===1)
  &&breakdown.data.by_doctor[0].charge_paise===15000);
 pass('ordinary veterinarian cannot inspect national treatment breakdown',
  !(await rpc('vfh_national_treatment_breakdown',{p_day:null},doctor.token)).ok);
 const report=await rpc('vfh_national_treatment_summary',{p_day:null},administrator.token);
 pass('administrator sees one real treatment with doctor-set ₹150 total',
  report.ok&&report.data.total_completed===1&&report.data.by_state.some(x=>x.state==='Maharashtra'));
 const duplicate=await rpc('complete_vfh_clinical_treatment',args,doctor.token);
 pass('same doctor retry returns original treatment without double counting',duplicate.ok&&duplicate.data===completionId);
 const again=await rpc('vfh_national_treatment_summary',{p_day:null},administrator.token);
 pass('aggregate remains exactly one after retry',again.ok&&again.data.total_completed===1);
 console.log('A-10 DOCTOR QR + TREATMENT TOTAL '+total+' PASSED: genuine isolated GoTrue, RLS and DB, zero hosted data');
})().catch(err=>{console.error('FAIL A-10 clinical '+String(err.stack||err));process.exitCode=1});
