/* A-06: ownerless rescue caregiver grant, audit, claim and transfer security. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted QA environment refused');
let n=0;function pass(label,value){assert.ok(value,label);n++;console.log('PASS rescue caregiver '+label)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
 Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
 ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(n,args,token)=>api('/rest/v1/rpc/'+n,'POST',args,token);
async function user(label){const email='qa-rescue-care-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const b=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(b.ok&&b.data.access_token);
 return{id:a.data.id,token:b.data.access_token};}
(async()=>{
 const [rescuer,caregiver,outsider,claimant,reviewer,nextOwner]=await Promise.all(
  ['rescue','caregiver','outsider','claimant','reviewer','newowner'].map(user));
 const registered=await rpc('register_ownerless_rescue_animal',{p_species:'Dog',p_label:'Synthetic Street Dog',p_nonce:randomUUID()},rescuer.token);
 assert.ok(registered.ok&&/^[0-9a-f-]{36}$/.test(registered.data));const animal=registered.data;
 const record=await api('/rest/v1/rescue_animal_registry?select=rescue_health_id&id=eq.'+animal,'GET',undefined,rescuer.token);
 assert.ok(record.ok&&record.data.length===1);const rescueId=record.data[0].rescue_health_id;
 const inviteArgs={p_rescue:animal,p_hours:24,p_confirm:true};
 pass('anonymous cannot sponsor rescuer grant',!(await rpc('invite_rescue_caregiver',inviteArgs,anon)).ok);
 pass('unrelated user cannot sponsor rescuer grant',!(await rpc('invite_rescue_caregiver',inviteArgs,outsider.token)).ok);
 pass('explicit sponsor confirmation required',!(await rpc('invite_rescue_caregiver',{...inviteArgs,p_confirm:false},rescuer.token)).ok);
 pass('duration bound at 168 hours',!(await rpc('invite_rescue_caregiver',{...inviteArgs,p_hours:200},rescuer.token)).ok);
 const invite=await rpc('invite_rescue_caregiver',inviteArgs,rescuer.token);
 pass('current rescuer produces secure single-use invite',invite.ok&&/^vfh-rescue-care:v1:[0-9a-f]{48}$/.test(invite.data));
 pass('caregiver cannot report without accepting',!(await rpc('record_rescue_caregiver_observation',{p_rescue:animal,p_observation:'Synthetic first observation'},caregiver.token)).ok);
 pass('rescuer cannot accept own invitation',!(await rpc('accept_rescue_caregiver',{p_token:invite.data,p_confirm:true},rescuer.token)).ok);
 pass('recipient consent is mandatory',!(await rpc('accept_rescue_caregiver',{p_token:invite.data,p_confirm:false},caregiver.token)).ok);
 const accepted=await rpc('accept_rescue_caregiver',{p_token:invite.data,p_confirm:true},caregiver.token);
 pass('caregiver accepts one-time invitation in authenticated session',accepted.ok&&/^[0-9a-f-]{36}$/.test(accepted.data));
 pass('already consumed invite cannot be replayed',!(await rpc('accept_rescue_caregiver',{p_token:invite.data,p_confirm:true},outsider.token)).ok);
 const inbox=await rpc('rescue_caregiver_inbox',{},caregiver.token);
 pass('caregiver inbox exposes only safe animal label and expiry',inbox.ok&&inbox.data.length===1&&inbox.data[0].animal_label==='Synthetic Street Dog'&&!('owner_user_id' in inbox.data[0]));
 const observation='Synthetic feeding observation without any clinical diagnosis';
 const write=await rpc('record_rescue_caregiver_observation',{p_rescue:animal,p_observation:observation},caregiver.token);
 pass('caregiver saves authenticated non-diagnostic rescue observation',write.ok&&/^[0-9a-f-]{36}$/.test(write.data));
 const ownerHistory=await api('/rest/v1/rescue_caregiver_observations?select=author_id,observation','GET',undefined,rescuer.token);
 pass('current rescuer can audit caregiver observations',ownerHistory.ok&&ownerHistory.data.length===1&&ownerHistory.data[0].author_id===caregiver.id);
 const foreignHistory=await api('/rest/v1/rescue_caregiver_observations?select=id','GET',undefined,outsider.token);
 pass('unrelated user cannot enumerate rescue observations',foreignHistory.ok&&foreignHistory.data.length===0);
 const reg=await api('/rest/v1/rescue_animal_registry?select=id','GET',undefined,caregiver.token);
 pass('caregiver is not automatically a registered owner',reg.ok&&reg.data.length===0);
 pass('caregiver cannot transfer ownership',!(await rpc('initiate_rescue_ownership_transfer',{p_rescue_health_id:rescueId,p_confirm:true},caregiver.token)).ok);
 pass('caregiver cannot forge observations by direct insert',
  !(await api('/rest/v1/rescue_caregiver_observations','POST',{rescue_id:animal,grant_id:accepted.data,author_id:outsider.id,observation},caregiver.token)).ok);
 pass('unrelated user cannot revoke grant',!(await rpc('revoke_rescue_caregiver',{p_grant:accepted.data},outsider.token)).ok);
 const claim=await rpc('request_rescue_ownership_claim',{p_rescue_health_id:rescueId,p_confirm:true},claimant.token);
 assert.ok(claim.ok&&claim.data);
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:reviewer.id},service)).ok);
 const decision=await rpc('review_rescue_ownership_claim',{p_claim_id:claim.data,p_approve:true,p_evidence_verified:true},reviewer.token);
 pass('independent ownership review executes via existing guarded workflow',decision.ok&&decision.data===true);
 const denied=await rpc('record_rescue_caregiver_observation',{p_rescue:animal,p_observation:observation},caregiver.token);
 pass('ownership approval immediately revokes old caregiver on active JWT',!denied.ok);
 const empty=await rpc('rescue_caregiver_inbox',{},caregiver.token);
 pass('ownership change immediately clears former caregiver inbox',empty.ok&&empty.data.length===0);
 pass('former rescuer cannot grant permissions after verified ownership',
  !(await rpc('invite_rescue_caregiver',inviteArgs,rescuer.token)).ok);
 const current=await rpc('invite_rescue_caregiver',inviteArgs,claimant.token);
 pass('new verified owner may issue fresh caregiver invitations',current.ok);
 const secondGrant=await rpc('accept_rescue_caregiver',{p_token:current.data,p_confirm:true},nextOwner.token);
 assert.ok(secondGrant.ok);
 const transfer=await rpc('initiate_rescue_ownership_transfer',{p_rescue_health_id:rescueId,p_confirm:true},claimant.token);
 assert.ok(transfer.ok&&transfer.data);
 const third=await user('recipient');
 const transferred=await rpc('accept_rescue_ownership_transfer',{p_token:transfer.data,p_confirm:true},third.token);
 pass('existing verified ownership transfer still operates',transferred.ok&&transferred.data===true);
 pass('ownership transfer revokes prior owner caregiver immediately',
  !(await rpc('record_rescue_caregiver_observation',{p_rescue:animal,p_observation:observation},nextOwner.token)).ok);
 const audit=await api('/rest/v1/rescue_caregiver_audit?select=event_kind','GET',undefined,third.token);
 pass('new owner can review immutable caregiver activity and ownership-change audit',
  audit.ok&&audit.data.some(x=>x.event_kind==='ownership_changed'));
 const otherAudit=await api('/rest/v1/rescue_caregiver_audit?select=id','GET',undefined,outsider.token);
 pass('unrelated account cannot see rescue caregiver audit',otherAudit.ok&&otherAudit.data.length===0);
 console.log('A-06 RESCUE CAREGIVER SECURITY '+n+' PASSED');
})().catch(e=>{console.error('FAIL A-06 rescue caregiver '+String(e.stack||e).replace(/[A-Za-z0-9_-]{48,}/g,'[REDACTED]'));process.exitCode=1});
