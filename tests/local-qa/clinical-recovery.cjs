/* Phase 7: genuine disposable Supabase authorization tests for veterinarian-authored clinical records.
 * All actors, clinics and notes are synthetic; no patient health information is used.
 */
const assert=require('node:assert/strict');const {randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials are required');
let count=0;
function pass(label,condition){assert.ok(condition,label);count++;console.log('PASS clinical recovery '+label)}
async function call(path,method='GET',payload,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(payload===undefined?{}:{'Content-Type':'application/json'})},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(fn,args,token)=>call('/rest/v1/rpc/'+fn,'POST',args,token);
async function user(label){
 const email='qa-clinical-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const created=await call('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(created.ok);
 const token=await call('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(token.ok&&token.data?.access_token);
 return{id:created.data.id,token:token.data.access_token};
}
(async()=>{
 const [owner,vet,foreignVet,reception,other]=await Promise.all(['owner','vet','foreign','reception','other'].map(user));
 const now=new Date().toISOString();
 const clinic=name=>({name,doctor_details:'Synthetic professional verification',address:'QA Clinical Road',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.08,longitude:72.88,consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'QA veterinarian',registration_number:'QA-NOT-REAL',registration_authority:'QA',identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true});
 const result=await call('/rest/v1/clinics?select=*','POST',[clinic('Synthetic Clinical A'),clinic('Synthetic Clinical B')],service);
 assert.ok(result.ok&&result.data.length===2);const [a,b]=result.data;
 const roles=await call('/rest/v1/vetnow_staff','POST',[{clinic_id:a.id,user_id:vet.id,professional_role:'veterinarian'},{clinic_id:a.id,user_id:reception.id,professional_role:'receptionist'},{clinic_id:b.id,user_id:foreignVet.id,professional_role:'veterinarian'}],service);
 assert.ok(roles.ok);
 const animals=await call('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic medical dog',species:'Dog'},owner.token);
 assert.ok(animals.ok&&animals.data?.length===1);const id=animals.data[0].id;
 const consent={p_animal:id,p_clinic:a.id,p_hours:24};
 const entry={p_animal:id,p_clinic:a.id,p_kind:'consultation',p_note:'Synthetic clinical encounter for database testing only',p_follow_up:new Date(Date.now()+86400000).toISOString()};
 pass('without consent veterinarian cannot author records',!(await rpc('record_veterinary_encounter',entry,vet.token)).ok);
 pass('unauthorized customer cannot consent for another animal',!(await rpc('authorize_animal_clinical_care',consent,other.token)).ok);
 pass('anonymous cannot consent',!(await rpc('authorize_animal_clinical_care',consent,anon)).ok);
 pass('owner cannot create official veterinarian clinical record',!(await rpc('record_veterinary_encounter',entry,owner.token)).ok);
 pass('reject consent over maximum duration',!(await rpc('authorize_animal_clinical_care',{...consent,p_hours:999},owner.token)).ok);
 const active=await rpc('authorize_animal_clinical_care',consent,owner.token);
 pass('owner grants explicit clinic-specific clinical care',active.ok&&/^[a-f0-9-]{36}$/.test(active.data));
 pass('other-clinic veterinarian cannot author encounters',!(await rpc('record_veterinary_encounter',entry,foreignVet.token)).ok);
 pass('receptionist cannot author clinical entries',!(await rpc('record_veterinary_encounter',entry,reception.token)).ok);
 pass('owner cannot author clinical entries after consent',!(await rpc('record_veterinary_encounter',entry,owner.token)).ok);
 const visit=await rpc('record_veterinary_encounter',entry,vet.token);
 pass('clinic veterinarian can record a real attributable encounter',visit.ok&&/^[a-f0-9-]{36}$/.test(visit.data));
 const kinds=['treatment','prescription','vaccination','diagnostic','surgery','hospitalization','follow_up'];
 const added=await Promise.all(kinds.map(k=>rpc('record_veterinary_encounter',{...entry,p_kind:k,p_follow_up:null},vet.token)));
 pass('all clinical record categories accept only veterinarian authorship',added.length===7&&added.every(x=>x.ok));
 pass('invalid clinical kind rejected',!(await rpc('record_veterinary_encounter',{...entry,p_kind:'auto_diagnosis'},vet.token)).ok);
 const list=await call('/rest/v1/animal_clinical_timeline?select=encounter_kind,author_vet_id&animal_id=eq.'+id,'GET',undefined,owner.token);
 pass('owner can view veterinarian attribution',list.ok&&list.data.length===8&&list.data.every(x=>x.author_vet_id===vet.id));
 const foreignRead=await call('/rest/v1/animal_clinical_timeline?select=id','GET',undefined,foreignVet.token);
 pass('foreign clinic cannot enumerate timeline',foreignRead.ok&&foreignRead.data.length===0);
 const otherRead=await call('/rest/v1/animal_clinical_timeline?select=id','GET',undefined,other.token);
 pass('unrelated customer cannot enumerate records',otherRead.ok&&otherRead.data.length===0);
 pass('direct insert cannot forge a veterinarian identity',!(await call('/rest/v1/animal_clinical_timeline','POST',{animal_id:id,clinic_id:a.id,author_vet_id:other.id,encounter_kind:'prescription',clinical_note:'Forgery'},other.token)).ok);
 const ownerRecovery={p_animal:id,p_appetite:'reduced',p_activity:'normal',p_symptoms:'Synthetic observation',p_note:'No real treatment'};
 const recovery=await rpc('record_animal_recovery',ownerRecovery,owner.token);
 pass('owner may record private nonclinical recovery observation',recovery.ok&&/^[0-9a-f-]{36}$/.test(recovery.data));
 pass('outsider cannot forge recovery',!(await rpc('record_animal_recovery',ownerRecovery,other.token)).ok);
 pass('vet cannot forge an owner recovery observation',!(await rpc('record_animal_recovery',ownerRecovery,vet.token)).ok);
 pass('reject invalid recovery observations',!(await rpc('record_animal_recovery',{...ownerRecovery,p_appetite:'magically_cured'},owner.token)).ok);
 const ownerView=await call('/rest/v1/animal_recovery_updates?select=author_id,appetite,activity&animal_id=eq.'+id,'GET',undefined,owner.token);
 pass('owner can see own recovery progress',ownerView.ok&&ownerView.data.length===1&&ownerView.data[0].author_id===owner.id);
 const vetView=await call('/rest/v1/animal_recovery_updates?select=id&animal_id=eq.'+id,'GET',undefined,vet.token);
 pass('current consent allows selected veterinarian to review recovery',vetView.ok&&vetView.data.length===1);
 const rev=await rpc('revoke_animal_clinical_care',{p_consent:active.data},owner.token);
 pass('animal owner can revoke clinical consent immediately',rev.ok&&rev.data===true);
 const after=await call('/rest/v1/animal_clinical_timeline?select=id','GET',undefined,vet.token);
 pass('revoked clinic cannot read clinical timeline',after.ok&&after.data.length===0);
 const afterRecovery=await call('/rest/v1/animal_recovery_updates?select=id','GET',undefined,vet.token);
 pass('revoked clinic cannot read owner recovery reports',afterRecovery.ok&&afterRecovery.data.length===0);
 pass('revoked clinic cannot append clinical encounter',!(await rpc('record_veterinary_encounter',entry,vet.token)).ok);
 const restore=await rpc('authorize_animal_clinical_care',consent,owner.token);assert.ok(restore.ok);
 const removed=await call('/rest/v1/vetnow_staff?clinic_id=eq.'+a.id+'&user_id=eq.'+vet.id,'DELETE',undefined,service);assert.ok(removed.ok);
 pass('role revocation removes professional clinical access',!(await rpc('record_veterinary_encounter',entry,vet.token)).ok);
 pass('removed veterinarian loses timeline read',((await call('/rest/v1/animal_clinical_timeline?select=id','GET',undefined,vet.token)).data||[]).length===0);
 pass('owner retains timeline history after clinical permission revocation',((await call('/rest/v1/animal_clinical_timeline?select=id','GET',undefined,owner.token)).data||[]).length===8);
 console.log('FEATURE13 CLINICAL TIMELINE AND RECOVERY TOTAL '+count+' PASSED; genuine synthetic GoTrue and local PostgreSQL');
})().catch(e=>{console.error('FAIL clinical recovery '+String(e.stack||e));process.exitCode=1});
