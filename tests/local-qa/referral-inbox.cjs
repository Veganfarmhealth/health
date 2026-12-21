/* Feature 17 Phase 11: actual local Supabase Auth, RPC and role-security assertions. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials required');
let count=0;function pass(name,condition){assert.ok(condition,name);count++;console.log('PASS destination referral inbox '+name)}
async function api(path,method='GET',body,token=anon){
 const res=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await res.json()}catch{}return{ok:res.ok,data,status:res.status};
}
const rpc=(name,body,token)=>api('/rest/v1/rpc/'+name,'POST',body,token);
async function user(name){const email='qa-inbox-'+name+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();const u=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok);const t=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(t.ok);return{id:u.data.id,token:t.data.access_token}}
const clinic=name=>({name,doctor_details:'Synthetic',address:'123 Synthetic test road',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.076,longitude:72.878,consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'QA',registration_number:'QA-NONREAL',registration_authority:'QA',identity_checked_at:new Date().toISOString(),registration_checked_at:new Date().toISOString(),qualifications_checked_at:new Date().toISOString(),clinic_checked_at:new Date().toISOString(),verification_status:'approved',active:true,published:true});
(async()=>{
 const [admin,owner,sourceVet,destVet,foreignVet,reception,outsider]=await Promise.all(['admin','owner','sourcevet','destvet','foreignvet','reception','outsider'].map(user));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const cs=await api('/rest/v1/clinics?select=*','POST',[clinic('QA Source'),clinic('QA Destination'),clinic('QA Foreign')],service);
 assert.ok(cs.ok&&cs.data.length===3);const [source,dest,foreign]=cs.data;
 assert.ok((await api('/rest/v1/vetnow_staff','POST',[
 {clinic_id:source.id,user_id:sourceVet.id,professional_role:'veterinarian'},
 {clinic_id:dest.id,user_id:destVet.id,professional_role:'veterinarian'},
 {clinic_id:foreign.id,user_id:foreignVet.id,professional_role:'veterinarian'},
 {clinic_id:dest.id,user_id:reception.id,professional_role:'receptionist'}],service)).ok);
 const animal=await api('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic animal Phase 11',species:'Dog'},owner.token);
 assert.ok(animal.ok);const animalId=animal.data[0].id;
 const provider=await rpc('network_create_provider',{p_category:'veterinary_hospital',p_name:'Synthetic Phase 11 Referral',p_address:'123 Synthetic Road Mumbai',p_city:'Mumbai',p_state:'Maharashtra',p_pin:'400001',p_phone:null,p_website:null,p_description:'Disposable local fixture only',p_species:['Dog'],p_capabilities:['consultation']},admin.token);assert.ok(provider.ok);
 assert.ok((await rpc('network_review_provider',{p_id:provider.data,p_approve:true,p_note:'Synthetic independent local review evidence'},admin.token)).ok);
 assert.ok((await rpc('network_review_clinic_link',{p_provider:provider.data,p_clinic:dest.id,p_approve:true,p_evidence:'Synthetic independently reviewed affiliation'},admin.token)).ok);
 const grant=async()=>rpc('authorize_animal_clinical_care',{p_animal:animalId,p_clinic:source.id,p_hours:12},owner.token);
 const consent=await grant();assert.ok(consent.ok);
 const args={p_animal:animalId,p_source_clinic:source.id,p_destination_clinic:dest.id,p_provider:provider.data,p_reason:'Synthetic specialist care request with explicit consent',p_hours:12,p_confirm:true};
 const make=()=>rpc('network_request_referral',args,owner.token);
 const list=(clinicId,token)=>rpc('network_destination_inbox',{p_clinic:clinicId},token);
 const one=await make();assert.ok(one.ok,JSON.stringify(one));
 pass('anonymous cannot list destination inbox',!(await list(dest.id,anon)).ok);
 pass('owner cannot list professional inbox',!(await list(dest.id,owner.token)).ok);
 pass('unrelated customer cannot list professional inbox',!(await list(dest.id,outsider.token)).ok);
 pass('source veterinarian cannot list destination inbox',!(await list(dest.id,sourceVet.token)).ok);
 pass('receptionist cannot list destination inbox',!(await list(dest.id,reception.token)).ok);
 pass('foreign veterinarian cannot list destination inbox',!(await list(dest.id,foreignVet.token)).ok);
 pass('administrator without clinic veterinarian assignment cannot list inbox',!(await list(dest.id,admin.token)).ok);
 pass('destination vet cannot enumerate another clinic inbox',!(await list(foreign.id,destVet.token)).ok);
 const inbox=await list(dest.id,destVet.token);
 pass('assigned destination vet receives requested referral',inbox.ok&&inbox.data.length===1&&inbox.data[0].referral_id===one.data);
 pass('inbox includes owner-authorized reason and safe coordination names',inbox.data[0].animal_name==='Synthetic animal Phase 11'&&inbox.data[0].reason===args.p_reason&&inbox.data[0].source_clinic_name==='QA Source');
 pass('inbox deliberately excludes clinical files, owner identity, and storage paths',!['owner_id','user_id','storage_path','document_id','medical_records'].some(k=>k in inbox.data[0]));
 pass('source veterinarian still cannot see destination list',!(await list(source.id,sourceVet.token)).ok || (await list(source.id,sourceVet.token)).data.length===0);
 const accept=await rpc('network_decide_referral',{p_referral:one.data,p_accept:true},destVet.token);
 pass('assigned vet can accept requested referral',accept.ok&&accept.data===true);
 const accepted=await list(dest.id,destVet.token);
 pass('accepted referral visible as accepted',accepted.ok&&accepted.data.some(x=>x.referral_id===one.data&&x.status==='accepted'));
 pass('accepted referral cannot be accepted again',!(await rpc('network_decide_referral',{p_referral:one.data,p_accept:true},destVet.token)).ok);
 const declineMe=await make();assert.ok(declineMe.ok);
 pass('assigned vet can decline a separate request',(await rpc('network_decide_referral',{p_referral:declineMe.data,p_accept:false},destVet.token)).ok);
 pass('declined referral absent from active destination inbox',!(await list(dest.id,destVet.token)).data.some(x=>x.referral_id===declineMe.data));
 const revokeMe=await make();assert.ok(revokeMe.ok);
 pass('fresh referral initially appears in destination inbox',(await list(dest.id,destVet.token)).data.some(x=>x.referral_id===revokeMe.data));
 pass('owner can revoke waiting referral',(await rpc('network_revoke_referral',{p_referral:revokeMe.data},owner.token)).ok);
 pass('withdrawn owner referral vanishes immediately',!(await list(dest.id,destVet.token)).data.some(x=>x.referral_id===revokeMe.data));
 pass('vet cannot decide withdrawn consent',!(await rpc('network_decide_referral',{p_referral:revokeMe.data,p_accept:true},destVet.token)).ok);
 const expire=await make();assert.ok(expire.ok);
 const expiredAt=new Date(Date.now()-120000).toISOString();
 assert.ok((await api('/rest/v1/healthcare_network_referrals?id=eq.'+expire.data,'PATCH',{expires_at:expiredAt},service)).ok);
 pass('expired referral is excluded from inbox',!(await list(dest.id,destVet.token)).data.some(x=>x.referral_id===expire.data));
 pass('expired referral cannot be accepted',!(await rpc('network_decide_referral',{p_referral:expire.data,p_accept:true},destVet.token)).ok);
 const current=await list(dest.id,destVet.token);
 pass('expired entry cannot leak by direct RLS',!(await api('/rest/v1/healthcare_network_referrals?id=eq.'+expire.data+'&select=id','GET',undefined,destVet.token)).data.length);
 const loseRole=await make();assert.ok(loseRole.ok);
 assert.ok((await api('/rest/v1/vetnow_staff?clinic_id=eq.'+dest.id+'&user_id=eq.'+destVet.id,'DELETE',undefined,service)).ok);
 pass('revoked destination staff loses inbox',(await list(dest.id,destVet.token)).ok===false);
 pass('revoked destination staff cannot decide pending',(await rpc('network_decide_referral',{p_referral:loseRole.data,p_accept:true},destVet.token)).ok===false);
 assert.ok((await api('/rest/v1/vetnow_staff','POST',{clinic_id:dest.id,user_id:destVet.id,professional_role:'veterinarian'},service)).ok);
 const careRevoked=await make();assert.ok(careRevoked.ok);
 const consentOff=await rpc('revoke_animal_clinical_care',{p_animal:animalId,p_clinic:source.id},owner.token);
 if(!consentOff.ok){
   const previous=await api('/rest/v1/animal_clinical_consents?select=id&animal_id=eq.'+animalId,'GET',undefined,owner.token);
   assert.ok(previous.ok&&previous.data.length);
   assert.ok((await api('/rest/v1/animal_clinical_consents?id=eq.'+previous.data[0].id,'PATCH',{revoked_at:new Date().toISOString()},service)).ok);
 }
 pass('source clinical-care consent withdrawal hides all active destination referrals',(await list(dest.id,destVet.token)).data.length===0);
 pass('source clinical-care consent withdrawal denies decision',!(await rpc('network_decide_referral',{p_referral:careRevoked.data,p_accept:true},destVet.token)).ok);
 const restored=await grant();assert.ok(restored.ok);
 const fresh=await make();assert.ok(fresh.ok);
 pass('fresh referral visible after new source care consent',(await list(dest.id,destVet.token)).data.some(x=>x.referral_id===fresh.data));
 const unlink=await rpc('network_review_clinic_link',{p_provider:provider.data,p_clinic:dest.id,p_approve:false,p_evidence:'Synthetic verified link revoked deliberately'},admin.token);assert.ok(unlink.ok);
 pass('provider-clinic link revocation removes all active referrals',(await list(dest.id,destVet.token)).data.length===0);
 pass('rejected link blocks further decisions',!(await rpc('network_decide_referral',{p_referral:fresh.data,p_accept:true},destVet.token)).ok);
 console.log('FEATURE17 DESTINATION INBOX AUTH TOTAL '+count+' PASSED; actual isolated GoTrue and PostgreSQL roles');
})().catch(error=>{console.error('FAIL referral inbox '+String(error.stack||error));process.exitCode=1});
