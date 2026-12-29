/* Feature 13: genuine authenticated, consent-scoped prescription regression in isolated Supabase. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials required');
let passed=0;function pass(label,ok){assert.ok(ok,label);passed++;console.log('PASS structured prescription '+label)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',
 ...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;const raw=await r.text();try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(fn,args,token)=>api('/rest/v1/rpc/'+fn,'POST',args,token);
async function user(label){
 const email='qa-prescription-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const b=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(b.ok&&b.data.access_token);
 return{id:a.data.id,token:b.data.access_token};
}
(async()=>{
 const [owner,vet,foreign,reception,other]=await Promise.all(['owner','vet','foreign','reception','other'].map(user));
 const now=new Date().toISOString();
 const clinic=name=>({name,doctor_details:'QA independent verification',address:'Isolated testing road',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.08,longitude:72.88,consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'Synthetic veterinarian',registration_number:'QA-ONLY',registration_authority:'QA',identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true});
 const c=await api('/rest/v1/clinics?select=id','POST',[clinic('Rx clinic A'),clinic('Rx clinic B')],service);
 assert.ok(c.ok&&c.data.length===2);const [a,b]=c.data;
 const staff=await api('/rest/v1/vetnow_staff','POST',[
  {clinic_id:a.id,user_id:vet.id,professional_role:'veterinarian'},
  {clinic_id:a.id,user_id:reception.id,professional_role:'receptionist'},
  {clinic_id:b.id,user_id:foreign.id,professional_role:'veterinarian'}],service);assert.ok(staff.ok);
 const animals=await api('/rest/v1/customer_animals?select=id','POST',{name:'Synthetic Rx dog',species:'Dog'},owner.token);
 assert.ok(animals.ok&&animals.data.length===1);const animal=animals.data[0].id;
 const args={p_animal:animal,p_clinic:a.id,p_medicine:'Synthetic labelled medication',p_directions:'Synthetic clinician-provided directions for isolated QA only',p_cautions:'Synthetic observation only',p_follow_up:new Date(Date.now()+86400000).toISOString()};
 pass('vet cannot issue before owner consent',!(await rpc('issue_veterinary_prescription',args,vet.token)).ok);
 pass('owner cannot issue a medical prescription',!(await rpc('issue_veterinary_prescription',args,owner.token)).ok);
 pass('receptionist cannot prescribe',!(await rpc('issue_veterinary_prescription',args,reception.token)).ok);
 pass('other clinic veterinarian cannot prescribe',!(await rpc('issue_veterinary_prescription',args,foreign.token)).ok);
 const consent=await rpc('authorize_animal_clinical_care',{p_animal:animal,p_clinic:a.id,p_hours:24},owner.token);
 assert.ok(consent.ok&&consent.data);
 pass('reject too-short directions',!(await rpc('issue_veterinary_prescription',{...args,p_directions:'wrong'},vet.token)).ok);
 pass('reject past follow-up',!(await rpc('issue_veterinary_prescription',{...args,p_follow_up:'2020-01-01T00:00:00Z'},vet.token)).ok);
 const issued=await rpc('issue_veterinary_prescription',args,vet.token);
 pass('consented vet issues attributable structured prescription',issued.ok&&/^[a-f0-9-]{36}$/.test(issued.data));
 const records=await api('/rest/v1/animal_veterinary_prescriptions?select=encounter_id,author_vet_id,medicine_label,clinician_directions&animal_id=eq.'+animal,'GET',undefined,owner.token);
 pass('owner sees human-authored dosage instructions privately',records.ok&&records.data.length===1&&records.data[0].encounter_id===issued.data&&records.data[0].author_vet_id===vet.id);
 const timeline=await api('/rest/v1/animal_clinical_timeline?select=id,encounter_kind,author_vet_id&id=eq.'+issued.data,'GET',undefined,owner.token);
 pass('clinical note and structured prescription committed together',timeline.ok&&timeline.data.length===1&&timeline.data[0].encounter_kind==='prescription'&&timeline.data[0].author_vet_id===vet.id);
 const otherRows=await api('/rest/v1/animal_veterinary_prescriptions?select=id','GET',undefined,other.token);
 pass('stranger cannot enumerate prescriptions',otherRows.ok&&otherRows.data.length===0);
 const foreignRows=await api('/rest/v1/animal_veterinary_prescriptions?select=id','GET',undefined,foreign.token);
 pass('foreign clinic cannot read prescriptions',foreignRows.ok&&foreignRows.data.length===0);
 pass('direct client prescription forgery forbidden',!(await api('/rest/v1/animal_veterinary_prescriptions','POST',{encounter_id:issued.data,animal_id:animal,clinic_id:a.id,author_vet_id:other.id,medicine_label:'Forged',clinician_directions:'Forged direction'},other.token)).ok);
 pass('owner cannot modify immutable prescription',!(await api('/rest/v1/animal_veterinary_prescriptions?id=eq.'+issued.data,'PATCH',{medicine_label:'Tampered'},owner.token)).ok);
 const revoked=await rpc('revoke_animal_clinical_care',{p_consent:consent.data},owner.token);assert.ok(revoked.ok);
 const after=await api('/rest/v1/animal_veterinary_prescriptions?select=id','GET',undefined,vet.token);
 pass('revocation immediately removes veterinarian read',after.ok&&after.data.length===0);
 pass('revocation blocks further prescription writing',!(await rpc('issue_veterinary_prescription',args,vet.token)).ok);
 const retained=await api('/rest/v1/animal_veterinary_prescriptions?select=id','GET',undefined,owner.token);
 pass('owner retains immutable clinical history',retained.ok&&retained.data.length===1);
 const restored=await rpc('authorize_animal_clinical_care',{p_animal:animal,p_clinic:a.id,p_hours:24},owner.token);assert.ok(restored.ok);
 const suspended=await api('/rest/v1/health_account_enforcements','POST',{user_id:vet.id,enforcement_status:'suspended',decided_by:owner.id,reason:'Synthetic QA clinical account suspended'},service);assert.ok(suspended.ok);
 pass('suspended veterinarian denied with existing Auth token',!(await rpc('issue_veterinary_prescription',args,vet.token)).ok);
 const hidden=await api('/rest/v1/animal_veterinary_prescriptions?select=id','GET',undefined,vet.token);
 pass('suspended veterinarian cannot read prescription on active JWT',hidden.ok&&hidden.data.length===0);
 console.log('FEATURE13 STRUCTURED PRESCRIPTIONS TOTAL '+passed+' PASSED');
})().catch(e=>{console.error('FAIL structured prescription '+String(e.stack||e));process.exitCode=1});
