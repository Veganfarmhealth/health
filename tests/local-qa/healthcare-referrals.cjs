/* Phase 9 Feature 17: genuine local GoTrue + PostgREST referral isolation. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);let checks=0;
function check(label,condition){assert.ok(condition,label);checks++;console.log('PASS healthcare referral '+label)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}return{ok:r.ok,status:r.status,data};
}
const rpc=(name,body,token)=>api('/rest/v1/rpc/'+name,'POST',body,token);
async function user(label){
 const email='qa-referral-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok);
 const t=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(t.ok);
 return{id:u.data.id,token:t.data.access_token};
}
const verifiedClinic=(name)=>({name,doctor_details:'Synthetic',address:'Lab lane',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.076,longitude:72.878,consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'QA',registration_number:'QA-NONREAL',registration_authority:'QA',identity_checked_at:new Date().toISOString(),registration_checked_at:new Date().toISOString(),qualifications_checked_at:new Date().toISOString(),clinic_checked_at:new Date().toISOString(),verification_status:'approved',active:true,published:true});
(async()=>{
 const [admin,owner,sourceVet,destVet,otherVet,outsider]=await Promise.all(['admin','owner','source','destination','foreign','outsider'].map(user));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const clinics=await api('/rest/v1/clinics?select=*','POST',[verifiedClinic('Synthetic source'),verifiedClinic('Synthetic destination'),verifiedClinic('Synthetic unrelated')],service);assert.ok(clinics.ok);
 const [source,dest,foreign]=clinics.data;
 assert.ok((await api('/rest/v1/vetnow_staff','POST',[
 {clinic_id:source.id,user_id:sourceVet.id,professional_role:'veterinarian'},
 {clinic_id:dest.id,user_id:destVet.id,professional_role:'veterinarian'},
 {clinic_id:foreign.id,user_id:otherVet.id,professional_role:'veterinarian'}],service)).ok);
 const animal=(await api('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic Dog',species:'Dog'},owner.token));assert.ok(animal.ok);const animalId=animal.data[0].id;
 const providerArgs={p_category:'veterinary_hospital',p_name:'Synthetic Referral Provider',p_address:'123 Lab Road Mumbai',p_city:'Mumbai',p_state:'Maharashtra',p_pin:'400001',p_phone:null,p_website:null,p_description:'Synthetic only',p_species:['Dog'],p_capabilities:['consultation']};
 const provider=await rpc('network_create_provider',providerArgs,admin.token);assert.ok(provider.ok);
 assert.ok((await rpc('network_review_provider',{p_id:provider.data,p_approve:true,p_note:'Synthetic local review evidence only'},admin.token)).ok);
 const args={p_animal:animalId,p_source_clinic:source.id,p_destination_clinic:dest.id,p_provider:provider.data,p_reason:'Synthetic referral with explicit consent',p_hours:2,p_confirm:true};
 check('anonymous cannot request referral',!(await rpc('network_request_referral',args,anon)).ok);
 check('stranger cannot request another animal referral',!(await rpc('network_request_referral',args,outsider.token)).ok);
 check('owner consent cannot be implicit',!(await rpc('network_request_referral',{...args,p_confirm:false},owner.token)).ok);
 check('source clinic must hold current owner care consent',!(await rpc('network_request_referral',args,owner.token)).ok);
 const consent=await rpc('authorize_animal_clinical_care',{p_animal:animalId,p_clinic:source.id,p_hours:2},owner.token);
 assert.ok(consent.ok,JSON.stringify(consent));
 check('unapproved duration rejected',!(await rpc('network_request_referral',{...args,p_hours:120},owner.token)).ok);
 check('unlinked network provider cannot create referral',!(await rpc('network_request_referral',args,owner.token)).ok);
 check('unrelated customer cannot approve provider-clinic link',!(await rpc('network_review_clinic_link',{p_provider:provider.data,p_clinic:dest.id,p_approve:true,p_evidence:'Independent synthetic review only'},outsider.token)).ok);
 check('admin cannot link without evidence',!(await rpc('network_review_clinic_link',{p_provider:provider.data,p_clinic:dest.id,p_approve:true,p_evidence:'short'},admin.token)).ok);
 const link=await rpc('network_review_clinic_link',{p_provider:provider.data,p_clinic:dest.id,p_approve:true,p_evidence:'Independent synthetic QA relationship reviewed'},admin.token);
 check('administrator can independently verify clinic relationship',link.ok&&link.data===true);
 check('foreign destination clinic does not inherit provider affiliation',!(await rpc('network_request_referral',{...args,p_destination_clinic:foreign.id},owner.token)).ok);
 const requested=await rpc('network_request_referral',args,owner.token);
 check('explicit owner can request limited referral',requested.ok&&typeof requested.data==='string');
 const id=requested.data;
 const visible=t=>api('/rest/v1/healthcare_network_referrals?select=id,animal_id,reason,status&id=eq.'+id,'GET',undefined,t);
 check('owner can view own referral',(await visible(owner.token)).data.length===1);
 check('source assigned veterinarian can see referral',(await visible(sourceVet.token)).data.length===1);
 check('destination assigned veterinarian can see referral',(await visible(destVet.token)).data.length===1);
 check('foreign clinic cannot enumerate referral',(await visible(otherVet.token)).data.length===0);
 check('unrelated customer cannot enumerate referral',(await visible(outsider.token)).data.length===0);
 check('anon cannot enumerate referral',!(await visible(anon)).ok || (await visible(anon)).data.length===0);
 check('client cannot forge direct referral insert',!(await api('/rest/v1/healthcare_network_referrals','POST',{...args},owner.token)).ok);
 check('foreign veterinarian cannot accept',!(await rpc('network_decide_referral',{p_referral:id,p_accept:true},otherVet.token)).ok);
 check('source veterinarian cannot accept',!(await rpc('network_decide_referral',{p_referral:id,p_accept:true},sourceVet.token)).ok);
 check('destination veterinarian can accept',(await rpc('network_decide_referral',{p_referral:id,p_accept:true},destVet.token)).ok);
 check('owner can revoke accepted referral',(await rpc('network_revoke_referral',{p_referral:id},owner.token)).ok);
 check('revocation hides referral from destination',(await visible(destVet.token)).data.length===0);
 check('revocation hides referral from source',(await visible(sourceVet.token)).data.length===0);
 check('revocation blocks further clinical decision',!(await rpc('network_decide_referral',{p_referral:id,p_accept:false},destVet.token)).ok);
 check('owner retains visible cancellation record',(await visible(owner.token)).data[0].status==='cancelled');
 const second=await rpc('network_request_referral',args,owner.token);
 check('owner can create fresh consent-bound referral',second.ok&&!!second.data);
 check('destination can initially see second referral',(await api('/rest/v1/healthcare_network_referrals?select=id&id=eq.'+second.data,'GET',undefined,destVet.token)).data.length===1);
 const unlink=await rpc('network_review_clinic_link',{p_provider:provider.data,p_clinic:dest.id,p_approve:false,p_evidence:'Independent synthetic QA relationship revoked'},admin.token);
 check('administrator can revoke affiliation',unlink.ok&&unlink.data===true);
 check('linked destination immediately loses referral access',(await api('/rest/v1/healthcare_network_referrals?select=id&id=eq.'+second.data,'GET',undefined,destVet.token)).data.length===0);
 check('link revocation blocks acceptance',!(await rpc('network_decide_referral',{p_referral:second.data,p_accept:true},destVet.token)).ok);
 check('link revocation blocks new requests',!(await rpc('network_request_referral',args,owner.token)).ok);
 check('owner retains private record after affiliation revoked',(await api('/rest/v1/healthcare_network_referrals?select=id&id=eq.'+second.data,'GET',undefined,owner.token)).data.length===1);
 console.log('FEATURE17 REFERRAL AUTH TOTAL '+checks+' PASSED; local synthetic fixtures only; no clinical payload exposed');
})().catch(e=>{console.error('FAIL referral '+String(e.stack||e));process.exitCode=1});
