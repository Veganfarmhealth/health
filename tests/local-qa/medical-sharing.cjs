/* Feature 13 Stage 1B: genuine local GoTrue, Storage and RLS sharing tests.
 * Owner consent, verified clinician, cross-clinic isolation, time and revocation.
 * All identities and PDF bytes are synthetic, never sent to production.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase credentials required');
let checks=0;function pass(label,predicate){assert.ok(predicate,label);checks++;console.log('PASS medical sharing '+label)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status};
}
async function user(label){
 const email='qa-share-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok);
 const t=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(t.ok&&t.data.access_token);
 return{id:u.data.id,token:t.data.access_token};
}
async function object(path,method,token,body,mime='application/pdf'){
 const r=await fetch(base+'/storage/v1/'+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,...(body?{'Content-Type':mime}:{})},...(body?{body}:{})});
 const bytes=r.ok?Buffer.from(await r.arrayBuffer()):Buffer.alloc(0);
 return{ok:r.ok,status:r.status,bytes};
}
const rpc=(name,payload,token)=>api('/rest/v1/rpc/'+name,'POST',payload,token);

// Local synthetic clearance fixture only; NOT a malware scan.
function localFixtureClear(id){
 if(!/^[0-9a-f-]{36}$/.test(id))throw Error('Invalid fixture UUID');
 const {execFileSync}=require('node:child_process');
 execFileSync('psql',['-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-c',"update public.animal_medical_documents set screening_status='cleared',scanner_evidence_id='LOCAL_SYNTHETIC_TEST_ONLY_NOT_SCANNED',screened_at=now(),cleared_at=now() where id='"+id+"'::uuid"],{env:{...process.env,PGPASSWORD:'postgres'},stdio:'ignore'});
}

(async()=>{
 const [owner,vet,foreignVet,reception,outsider]=await Promise.all(['owner','vet','foreign-vet','reception','outsider'].map(user));
 const now=new Date().toISOString();
 const clinic=n=>({name:n,doctor_details:'Synthetic only',address:'QA Lane',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.076,longitude:72.878,consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'QA',registration_number:'QA-NONREAL',registration_authority:'QA',identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true});
 const cl=await api('/rest/v1/clinics?select=*','POST',[clinic('QA verified sharing clinic'),clinic('QA unrelated clinic')],service);
 assert.ok(cl.ok&&cl.data.length===2);const [one,two]=cl.data;
 const roles=await api('/rest/v1/vetnow_staff','POST',[
 {clinic_id:one.id,user_id:vet.id,professional_role:'veterinarian'},
 {clinic_id:one.id,user_id:reception.id,professional_role:'receptionist'},
 {clinic_id:two.id,user_id:foreignVet.id,professional_role:'veterinarian'}],service);assert.ok(roles.ok);
 const animals=await api('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic sharing animal',species:'Dog'},owner.token);assert.ok(animals.ok);
 const animal=animals.data[0];
 const path=owner.id+'/'+animal.id+'/'+randomUUID()+'.pdf',content=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n');
 pass('owner uploads private synthetic document',(await object('object/vfh-medical-private/'+path,'POST',owner.token,content)).ok);
 const meta=await api('/rest/v1/animal_medical_documents?select=*','POST',
  {user_id:owner.id,animal_id:animal.id,storage_path:path,document_kind:'report',display_name:'Synthetic',content_type:'application/pdf',file_size_bytes:content.length},owner.token);
 assert.ok(meta.ok&&meta.data.length===1);const doc=meta.data[0];
 const pending=await object('object/authenticated/vfh-medical-private/'+path,'GET',owner.token);
 pass('unscanned owner upload cannot be downloaded',!pending.ok);
 localFixtureClear(doc.id);
 const download=(who)=>object('object/authenticated/vfh-medical-private/'+path,'GET',who.token);
 pass('veterinarian has no access without owner consent',!(await download(vet)).ok);
 pass('anonymous cannot read files',!(await object('object/authenticated/vfh-medical-private/'+path,'GET',anon)).ok);
 const args={p_document_id:doc.id,p_clinic_id:one.id,p_hours:2};
 pass('stranger cannot authorize another animal document',!(await rpc('grant_medical_document',args,outsider.token)).ok);
 pass('owner cannot grant to unknown clinic',!(await rpc('grant_medical_document',{...args,p_clinic_id:randomUUID()},owner.token)).ok);
 pass('reject excessive consent duration',!(await rpc('grant_medical_document',{...args,p_hours:720},owner.token)).ok);
 const g=await rpc('grant_medical_document',args,owner.token);
 pass('owner explicitly grants selected verified clinic',g.ok&&/^[a-f0-9-]{36}$/.test(g.data));
 const grantId=g.data;
 pass('selected veterinarian can read exact bytes',((await download(vet)).bytes.equals(content)));
 pass('receptionist cannot download',!(await download(reception)).ok);
 pass('other-clinic veterinarian cannot download',!(await download(foreignVet)).ok);
 pass('unrelated customer cannot download',!(await download(outsider)).ok);
 pass('cross-clinic staff cannot request mediated access',!(await rpc('request_shared_medical_document',{p_grant_id:grantId},foreignVet.token)).ok);
 const request=await rpc('request_shared_medical_document',{p_grant_id:grantId},vet.token);
 pass('clinician authenticated access request returns only scoped storage path',request.ok&&request.data===path);
 const history=await api('/rest/v1/medical_document_access_audit?select=action,actor_id&grant_id=eq.'+grantId,'GET',undefined,owner.token);
 pass('owner sees consent and mediated access audit',history.ok&&history.data.some(x=>x.action==='granted')&&history.data.some(x=>x.action==='access_requested'));
 const hidden=await api('/rest/v1/medical_document_access_audit?select=id','GET',undefined,outsider.token);
 pass('outsider cannot enumerate sharing audit',hidden.ok&&hidden.data.length===0);
 pass('client cannot forge grant',!(await api('/rest/v1/medical_document_grants','POST',{document_id:doc.id,owner_user_id:outsider.id,clinic_id:two.id,expires_at:new Date(Date.now()+3600000).toISOString()},outsider.token)).ok);
 pass('stranger cannot revoke consent',!(await rpc('revoke_medical_document_grant',{p_grant_id:grantId},outsider.token)).ok);
 const revoked=await rpc('revoke_medical_document_grant',{p_grant_id:grantId},owner.token);
 pass('owner immediately revokes future access',revoked.ok&&revoked.data===true);
 pass('revoked veterinarian download now denied',!(await download(vet)).ok);
 pass('revoked clinician request now denied',!(await rpc('request_shared_medical_document',{p_grant_id:grantId},vet.token)).ok);
 pass('revoked clinician cannot mint a new signed URL',!(await api('/storage/v1/object/sign/vfh-medical-private/'+path,'POST',{expiresIn:60},vet.token)).ok);
 const again=await rpc('grant_medical_document',args,owner.token);
 pass('explicit renewal permitted without new public exposure',again.ok&&again.data===grantId);
 pass('renewed veterinarian access works',(await download(vet)).ok);
 const expiry=await api('/rest/v1/medical_document_grants?id=eq.'+grantId,'PATCH',{granted_at:new Date(Date.now()-3*3600000).toISOString(),expires_at:new Date(Date.now()-2*3600000).toISOString()},service);
 assert.ok(expiry.ok);
 pass('expired access automatically denied by live policy',!(await download(vet)).ok);
 pass('expired mediated request denied',!(await rpc('request_shared_medical_document',{p_grant_id:grantId},vet.token)).ok);
 await rpc('grant_medical_document',args,owner.token);
 const disable=await api('/rest/v1/vetnow_staff?clinic_id=eq.'+one.id+'&user_id=eq.'+vet.id,'DELETE',undefined,service);assert.ok(disable.ok);
 pass('revoked professional role loses access immediately',!(await download(vet)).ok);
 pass('private metadata remains invisible to clinic staff',((await api('/rest/v1/animal_medical_documents?select=id','GET',undefined,vet.token)).data||[]).length===0);
 pass('owner still accesses own original file',(await download(owner)).ok);
 console.log('FEATURE13 CLINIC SHARING TOTAL '+checks+' PASSED; request audit only, not complete download telemetry; synthetic local files');
})().catch(e=>{console.error('FAIL medical sharing '+String(e.message||e));process.exitCode=1});
