/* B10 Stage3 isolated auth: grievances and handover cannot be forged. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const root='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error('Hosted test refused');
let n=0;function pass(name,ok){assert.ok(ok,name);console.log('PASS B10 HANDOVER '+name);n++}
async function api(path,method='GET',payload,token=anon){const response=await fetch(root+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(payload===undefined?{}:{'Content-Type':'application/json'})},...(payload===undefined?{}:{body:JSON.stringify(payload)})});const raw=await response.text();let data;try{data=JSON.parse(raw)}catch{data=raw}return{ok:response.ok,data,status:response.status}}
const rpc=(name,p,token)=>api('/rest/v1/rpc/'+name,'POST',p,token);
async function user(label){const email='qa-b10-stage3-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();const created=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(created.ok);const auth=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(auth.ok);return{id:created.data.id,token:auth.data.access_token}}
(async()=>{
const [owner,other,admin]=await Promise.all(['owner','other','admin'].map(user));assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
const animal=await rpc('register_ownerless_rescue_animal',{p_species:'Dog',p_label:'Synthetic stage 3 rescue',p_nonce:randomUUID()},owner.token);assert.ok(animal.ok);
const req=await rpc('vfh_request_rescue_emergency',{p_rescue:animal.data,p_urgency:'urgent',p_situation:'Synthetic test rescue for private handover checks',p_pickup_area:'Synthetic Mumbai area'},owner.token);assert.ok(req.ok);const id=req.data;
pass('anonymous cannot read case history',!(await rpc('vfh_my_rescue_case_history',{p_emergency:id},anon)).ok);
pass('other user cannot read private history',!(await rpc('vfh_my_rescue_case_history',{p_emergency:id},other.token)).ok);
const history=await rpc('vfh_my_rescue_case_history',{p_emergency:id},owner.token);
pass('rescue coordinator obtains private Animal Health ID linked history',history.ok&&history.data.rescue_id===animal.data&&history.data.events.length===1);
const grievance={p_emergency:id,p_reason:'Synthetic verified grievance regarding rescue coordination response'};
pass('unauthorized user cannot open a rescue grievance',!(await rpc('vfh_submit_rescue_grievance',grievance,other.token)).ok);
const reported=await rpc('vfh_submit_rescue_grievance',grievance,owner.token);
pass('owner creates a private grievance',reported.ok&&typeof reported.data==='string');
pass('duplicate grievance for same case and reporter denied',!(await rpc('vfh_submit_rescue_grievance',grievance,owner.token)).ok);
pass('ordinary user cannot review grievance',!(await rpc('vfh_admin_review_rescue_grievance',{p_grievance:reported.data,p_decision:'resolved',p_note:'Unauthorized synthetic grievance adjudication'},other.token)).ok);
pass('admin cannot handover case without actual provider assignment',!(await rpc('vfh_admin_propose_rescue_handover',{p_emergency:id,p_clinic:randomUUID(),p_reason:'Synthetic handover before verified assignment'},admin.token)).ok);
const reviewed=await rpc('vfh_admin_review_rescue_grievance',{p_grievance:reported.data,p_decision:'reviewing',p_note:'Synthetic independent review initiated with documented case evidence'},admin.token);
pass('independent admin records grievance investigation',reviewed.ok&&reviewed.data===true);
const finalized=await rpc('vfh_admin_review_rescue_grievance',{p_grievance:reported.data,p_decision:'resolved',p_note:'Synthetic independent review resolved with documented test rationale'},admin.token);
pass('independent admin completes grievance review',finalized.ok&&finalized.data===true);
pass('closed grievance review cannot be replayed',!(await rpc('vfh_admin_review_rescue_grievance',{p_grievance:reported.data,p_decision:'resolved',p_note:'Synthetic repeated review is disallowed'},admin.token)).ok);
const scoped=await rpc('vfh_my_rescue_case_history',{p_emergency:id},owner.token);
pass('reporter sees own updated grievance status',scoped.ok&&scoped.data.grievances.some(g=>g.id===reported.data&&g.status==='resolved'));
// Verify receiving clinic acknowledgement with real individual JWTs.
const clinicName='Synthetic B10 Receiving Facility';
const clinic=await api('/rest/v1/clinics?select=id','POST',{
 name:clinicName,doctor_details:'Disposable QA only',address:'Synthetic Clinic Road',
 city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
 latitude:19.076,longitude:72.877,consultation_fee_paise:0,services:['consultation'],
 species:['Dog'],doctor_name:'Synthetic QA doctor',registration_number:'QA-B10-NOT-REAL',
 registration_authority:'Synthetic Test Council',identity_checked_at:new Date().toISOString(),
 registration_checked_at:new Date().toISOString(),qualifications_checked_at:new Date().toISOString(),
 clinic_checked_at:new Date().toISOString(),verification_status:'approved',active:true,published:true},service);
assert.ok(clinic.ok&&clinic.data.length===1,JSON.stringify(clinic.data));const clinicId=clinic.data[0].id;
const receivingStaff=await user('receiving-clinic');
const membership=await api('/rest/v1/vetnow_staff','POST',{
 clinic_id:clinicId,user_id:receivingStaff.id,professional_role:'clinic_administrator'},service);
assert.ok(membership.ok,JSON.stringify(membership.data));
const provider=await api('/rest/v1/healthcare_network_providers?select=id','POST',{
 category:'animal_ambulance',name:'Synthetic B10 handover transport',
 description:'Verified only in disposable QA',address:'Synthetic Road',
 city:'Mumbai',state:'Maharashtra',pin_code:'400001',
 approved:true,published:true,active:true,reviewed_by:admin.id,verified_at:new Date().toISOString()},service);
assert.ok(provider.ok&&provider.data.length===1,JSON.stringify(provider.data));
const providerId=provider.data[0].id;
const confirmed=await rpc('vfh_admin_set_rescue_availability',{
 p_provider:providerId,p_state:'available',p_minutes:15,
 p_note:'Synthetic contact confirms availability in disposable QA'},admin.token);
assert.ok(confirmed.ok&&confirmed.data===true,JSON.stringify(confirmed.data));
const assigned=await rpc('vfh_admin_advance_rescue_emergency',{
 p_emergency:id,p_next_state:'assigned',p_provider:providerId,
 p_evidence:'Synthetic verified assignment for handover workflow QA'},admin.token);
assert.ok(assigned.ok&&assigned.data===true,JSON.stringify(assigned.data));
const handover={p_emergency:id,p_clinic:clinicId,p_reason:'Synthetic rescue-to-clinic handover for independent receiving approval'};
pass('ordinary rescuer cannot propose clinic handover',!(await rpc('vfh_admin_propose_rescue_handover',handover,owner.token)).ok);
const proposal=await rpc('vfh_admin_propose_rescue_handover',handover,admin.token);
pass('administrator proposes only, not received',proposal.ok&&proposal.data===true);
pass('duplicate handover proposal rejected',!(await rpc('vfh_admin_propose_rescue_handover',handover,admin.token)).ok);
const pending=await rpc('vfh_my_rescue_case_history',{p_emergency:id},owner.token);
pass('rescuer sees handover proposed, not accepted',pending.ok&&pending.data?.handover?.status==='proposed');
pass('rescuer cannot forge clinic receipt',!(await rpc('vfh_clinic_respond_rescue_handover',{p_emergency:id,p_accept:true},owner.token)).ok);
pass('unrelated customer cannot forge clinic receipt',!(await rpc('vfh_clinic_respond_rescue_handover',{p_emergency:id,p_accept:true},other.token)).ok);
const inbox=await rpc('vfh_my_clinic_rescue_handovers',{p_clinic:clinicId},receivingStaff.token);
pass('receiving clinic lists its own pending proposal',inbox.ok&&inbox.data?.some(x=>x.emergency_id===id&&x.status==='proposed'));
pass('unrelated account cannot enumerate clinic inbox',!(await rpc('vfh_my_clinic_rescue_handovers',{p_clinic:clinicId},other.token)).ok);
const accepted=await rpc('vfh_clinic_respond_rescue_handover',{p_emergency:id,p_accept:true},receivingStaff.token);
pass('actual receiving clinic staff JWT acknowledges handover',accepted.ok&&accepted.data===true);
const received=await rpc('vfh_my_rescue_case_history',{p_emergency:id},owner.token);
pass('rescuer sees independently received clinic handover',received.ok&&received.data?.handover?.status==='received');
const afterAccept=await rpc('vfh_my_clinic_rescue_handovers',{p_clinic:clinicId},receivingStaff.token);
pass('clinic inbox reflects independent receipt',afterAccept.ok&&afterAccept.data?.some(x=>x.emergency_id===id&&x.status==='received'));
pass('duplicate receiving-clinic acceptance rejected',!(await rpc('vfh_clinic_respond_rescue_handover',{p_emergency:id,p_accept:true},receivingStaff.token)).ok);
pass('direct REST cannot enumerate grievance details',!(await api('/rest/v1/vfh_rescue_grievances?select=*','GET',undefined,owner.token)).ok);
pass('private evidence metadata has no customer REST read',!(await api('/rest/v1/vfh_rescue_evidence?select=*','GET',undefined,owner.token)).ok);
console.log('B10 STAGE3 AUTH QA '+n+' PASSED; no external dispatch, evidence upload or clinic receipt claimed');
})().catch(e=>{console.error('FAIL B10 STAGE3 '+String(e.stack||e));process.exitCode=1});
