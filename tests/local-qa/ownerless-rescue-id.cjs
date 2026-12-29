/* Feature 12 ownerless rescue identity: real disposable GoTrue, RLS and audited consent.
 * Synthetic data only; no real animal or human medical information.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase credentials required');
let passed=0;function pass(label,ok){assert.ok(ok,label);passed++;console.log('PASS rescue animal '+label)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;const raw=await r.text();try{data=JSON.parse(raw)}catch{}return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){
 const email='vfh-rescue-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok);
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok&&s.data.access_token);
 const verified=await req('/auth/v1/user','GET',undefined,s.data.access_token);assert.equal(verified.data?.id,u.data.id);
 return{id:u.data.id,token:s.data.access_token};
}
(async()=>{
 const [rescuer,claimant,recipient,other,admin]=await Promise.all(['rescuer','claimant','recipient','other','admin'].map(user));
 const adminRole=await req('/rest/v1/admin_users','POST',{user_id:admin.id},service);assert.ok(adminRole.ok);
 const args={p_species:'Dog',p_label:'Synthetic unowned street dog',p_nonce:randomUUID()};
 pass('anonymous cannot register ownerless animal',!(await rpc('register_ownerless_rescue_animal',args,anon)).ok);
 const create=await rpc('register_ownerless_rescue_animal',args,rescuer.token);
 pass('authenticated rescuer registers independent record',create.ok&&/^[a-f0-9-]{36}$/.test(create.data));
 const animalId=create.data;
 const same=await rpc('register_ownerless_rescue_animal',args,rescuer.token);
 pass('rescue registration idempotent',same.ok&&same.data===animalId);
 pass('reusing nonce with forged species rejected',!(await rpc('register_ownerless_rescue_animal',{...args,p_species:'Cat'},rescuer.token)).ok);
 const registry=await req('/rest/v1/rescue_animal_registry?select=id,rescue_health_id,owner_user_id,registered_by&id=eq.'+animalId,'GET',undefined,rescuer.token);
 pass('stable private rescue ID without invented owner',registry.ok&&registry.data.length===1&&registry.data[0].owner_user_id===null&&/^VFH-R-[A-F0-9]{32}$/.test(registry.data[0].rescue_health_id));
 const rescueId=registry.data[0].rescue_health_id;
 const outsider=await req('/rest/v1/rescue_animal_registry?select=id','GET',undefined,other.token);
 pass('unrelated customer cannot enumerate rescue animals',outsider.ok&&outsider.data.length===0);
 pass('unauthenticated registry cannot read',!(await req('/rest/v1/rescue_animal_registry?select=id','GET',undefined,anon)).ok);
 pass('client cannot forge rescue ownership via UPDATE',!(await req('/rest/v1/rescue_animal_registry?id=eq.'+animalId,'PATCH',{owner_user_id:other.id},rescuer.token)).ok);
 const claimArgs={p_rescue_health_id:rescueId,p_confirm:true};
 pass('claim cannot omit explicit consent',!(await rpc('request_rescue_ownership_claim',{...claimArgs,p_confirm:false},claimant.token)).ok);
 const claim=await rpc('request_rescue_ownership_claim',claimArgs,claimant.token);
 pass('claim submitted pending independent review',claim.ok&&/^[0-9a-f-]{36}$/.test(claim.data));
 pass('duplicate claim returns same pending review',((await rpc('request_rescue_ownership_claim',claimArgs,claimant.token)).data===claim.data));
 pass('another customer cannot replace pending claim',!(await rpc('request_rescue_ownership_claim',claimArgs,other.token)).ok);
 const review={p_claim_id:claim.data,p_approve:true,p_evidence_verified:true};
 pass('rescuer cannot self-approve claim',!(await rpc('review_rescue_ownership_claim',review,rescuer.token)).ok);
 pass('claimant cannot self-approve claim',!(await rpc('review_rescue_ownership_claim',review,claimant.token)).ok);
 pass('admin cannot bypass evidence verification',!(await rpc('review_rescue_ownership_claim',{...review,p_evidence_verified:false},admin.token)).ok);
 const approved=await rpc('review_rescue_ownership_claim',review,admin.token);
 pass('independent admin approves verified claim',approved.ok&&approved.data===true);
 const verified=await req('/rest/v1/rescue_animal_registry?select=owner_user_id,rescue_health_id&id=eq.'+animalId,'GET',undefined,claimant.token);
 pass('new verified owner may read same stable ID',verified.ok&&verified.data.length===1&&verified.data[0].owner_user_id===claimant.id&&verified.data[0].rescue_health_id===rescueId);
 pass('no direct claim mutability',!(await req('/rest/v1/rescue_animal_claims?id=eq.'+claim.data,'PATCH',{status:'approved'},other.token)).ok);
 const bad=await rpc('initiate_rescue_ownership_transfer',{p_rescue_health_id:rescueId,p_confirm:true},other.token);
 pass('unrelated account cannot initiate transfer',!bad.ok);
 pass('owner must consent before transfer',!(await rpc('initiate_rescue_ownership_transfer',{p_rescue_health_id:rescueId,p_confirm:false},claimant.token)).ok);
 const issued=await rpc('initiate_rescue_ownership_transfer',{p_rescue_health_id:rescueId,p_confirm:true},claimant.token);
 pass('owner issued an expiring opaque transfer',issued.ok&&/^vfh-rescue-transfer:v1:[a-f0-9]{48}$/.test(issued.data));
 pass('recipient must explicitly consent',!(await rpc('accept_rescue_ownership_transfer',{p_token:issued.data,p_confirm:false},recipient.token)).ok);
 pass('issuer cannot accept own transfer',!(await rpc('accept_rescue_ownership_transfer',{p_token:issued.data,p_confirm:true},claimant.token)).ok);
 pass('forged transfer token rejected',!(await rpc('accept_rescue_ownership_transfer',{p_token:'vfh-rescue-transfer:v1:'+'0'.repeat(48),p_confirm:true},recipient.token)).ok);
 const accepted=await rpc('accept_rescue_ownership_transfer',{p_token:issued.data,p_confirm:true},recipient.token);
 pass('recipient explicitly accepts valid transfer',accepted.ok&&accepted.data===true);
 pass('transfer replay rejected',!(await rpc('accept_rescue_ownership_transfer',{p_token:issued.data,p_confirm:true},other.token)).ok);
 const moved=await req('/rest/v1/rescue_animal_registry?select=owner_user_id,rescue_health_id&id=eq.'+animalId,'GET',undefined,recipient.token);
 pass('new owner receives identical stable ID',moved.ok&&moved.data.length===1&&moved.data[0].owner_user_id===recipient.id&&moved.data[0].rescue_health_id===rescueId);
 const removed=await req('/rest/v1/rescue_animal_registry?select=id&id=eq.'+animalId,'GET',undefined,claimant.token);
 pass('former verified owner loses private access',removed.ok&&removed.data.length===0);
 const audits=await req('/rest/v1/rescue_animal_audit?select=event_kind&animal_id=eq.'+animalId,'GET',undefined,recipient.token);
 pass('auditable registration, claim, transfer lifecycle',audits.ok&&['registered','claim_requested','claim_approved','transfer_initiated','transferred'].every(x=>audits.data.some(e=>e.event_kind===x)));
 const hidden=await req('/rest/v1/rescue_animal_audit?select=event_kind','GET',undefined,other.token);
 pass('stranger cannot access private identity audit',hidden.ok&&hidden.data.length===0);
 const ownerAnimal=await req('/rest/v1/customer_animals?select=id','GET',undefined,recipient.token);
 pass('rescue identity creates no false customer animal owner record',ownerAnimal.ok&&ownerAnimal.data.length===0);

 // Expiry and replacement semantics: a newly issued invitation revokes all older
 // unconsumed tokens, and an expired token cannot transfer the stable identity.
 const first=await rpc('initiate_rescue_ownership_transfer',{p_rescue_health_id:rescueId,p_confirm:true},recipient.token);
 pass('current owner can issue a new transfer after prior transfer',first.ok&&/^vfh-rescue-transfer:v1:[a-f0-9]{48}$/.test(first.data));
 const second=await rpc('initiate_rescue_ownership_transfer',{p_rescue_health_id:rescueId,p_confirm:true},recipient.token);
 pass('reissuing transfer creates a replacement invitation',second.ok&&/^vfh-rescue-transfer:v1:[a-f0-9]{48}$/.test(second.data));
 pass('replacement revokes previously issued unconsumed token',!(await rpc('accept_rescue_ownership_transfer',{p_token:first.data,p_confirm:true},other.token)).ok);
 const {execFileSync}=require('node:child_process');
 const secret=second.data.slice(23);
 const expireSql="update public.rescue_animal_transfer_tokens set expires_at=now()-interval '1 second' where token_hash=pg_catalog.sha256(pg_catalog.convert_to('"+secret+"','UTF8'))";
 execFileSync('psql',['-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-c',expireSql],{env:{...process.env,PGPASSWORD:'postgres'},stdio:'ignore'});
 pass('expired transfer invitation is rejected',!(await rpc('accept_rescue_ownership_transfer',{p_token:second.data,p_confirm:true},other.token)).ok);
 const stillOwner=await req('/rest/v1/rescue_animal_registry?select=owner_user_id&id=eq.'+animalId,'GET',undefined,recipient.token);
 pass('expired or superseded invitation never changes current owner',stillOwner.ok&&stillOwner.data.length===1&&stillOwner.data[0].owner_user_id===recipient.id);

 console.log('FEATURE12 OWNERLESS RESCUE ID TOTAL '+passed+' PASSED (isolated local JWTs and DB)');
})().catch(e=>{console.error('FAIL rescue identity '+String(e.message||e).replace(/vfh-rescue-transfer:v1:[a-f0-9]{48}/g,'[REDACTED TOKEN]'));process.exitCode=1});
