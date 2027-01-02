/* B-13: emergency coordination and assignment remain independent of private Trust Score. Disposable local Supabase only. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Refusing hosted Trust Score / emergency QA');
let n=0;function pass(name,ok){assert.ok(ok,name);console.log('PASS B13 TRUST INDEPENDENCE '+name);n++}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>api('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){const email='qa-b13-independent-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const made=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(made.ok);
 const login=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(login.ok&&login.data.access_token);
 return{id:made.data.id,token:login.data.access_token,email,password};}
(async()=>{
 const [admin,...owners]=await Promise.all(['admin','zero','forty'].map(user));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const aal1=admin.token;
 const deniedQueue=await rpc('vfh_admin_rescue_coordination_queue',{},aal1);
 pass('AAL1 administrator cannot read rescue coordination queue',deniedQueue.ok&&Array.isArray(deniedQueue.data)&&deniedQueue.data.length===0);
 const deniedBoard=await rpc('vfh_admin_rescue_provider_board',{},aal1);
 pass('AAL1 administrator cannot read provider availability board',deniedBoard.ok&&Array.isArray(deniedBoard.data)&&deniedBoard.data.length===0);
 const deniedAvailability=await rpc('vfh_admin_set_rescue_availability',{p_provider:'00000000-0000-0000-0000-000000000000',p_state:'available',p_minutes:30,p_note:'AAL1 must be denied before any privileged action'},aal1);
 pass('AAL1 administrator cannot set rescue availability',!deniedAvailability.ok&&deniedAvailability.data?.code==='42501');
 const deniedAdvance=await rpc('vfh_admin_advance_rescue_emergency',{p_emergency:'00000000-0000-0000-0000-000000000000',p_next_state:'assigned',p_provider:null,p_evidence:'AAL1 must be denied before any privileged action'},aal1);
 pass('AAL1 administrator cannot advance emergency coordination',!deniedAdvance.ok&&deniedAdvance.data?.code==='42501');
 await upgradeToAal2(admin,anon);
 pass('genuine administrator session upgraded to AAL2',(await api('/auth/v1/user','GET',undefined,admin.token)).ok);
 const provider=await api('/rest/v1/healthcare_network_providers?select=id','POST',{
  category:'animal_ambulance',name:'Synthetic B13 verified ambulance provider',
  description:'Disposable test provider; no real dispatch',address:'Synthetic Test Road',
  city:'Mumbai',state:'Maharashtra',pin_code:'400001',approved:true,published:true,active:true,
  reviewed_by:admin.id,verified_at:new Date().toISOString()},service);
 assert.ok(provider.ok&&provider.data.length===1,JSON.stringify(provider.data));const providerId=provider.data[0].id;
 assert.ok((await rpc('vfh_admin_set_rescue_availability',{p_provider:providerId,p_state:'available',p_minutes:30,
  p_note:'Synthetic provider availability verified only in disposable QA'},admin.token)).ok);
 for(const [owner,delta,expected] of [[owners[0],-60,0],[owners[1],-20,40]]){
  const event=await api('/rest/v1/vfh_trust_score_events','POST',{
   account_id:owner.id,event_kind:'independent_correction',delta,decided_by:admin.id,
   private_reason:'Synthetic Trust Score boundary fixture for isolated B13 emergency test'},service);
  assert.ok(event.ok,JSON.stringify(event.data));
  const score=await rpc('vfh_my_trust_score',{},owner.token);
  pass('account fixture reaches score '+expected,score.ok&&score.data.score===expected&&score.data.emergency_eligible_independent===true);
  const animal=await rpc('register_ownerless_rescue_animal',{p_species:'Dog',p_label:'Synthetic B13 low-score rescue',p_nonce:randomUUID()},owner.token);
  assert.ok(animal.ok,JSON.stringify(animal.data));
  const emergency=await rpc('vfh_request_rescue_emergency',{p_rescue:animal.data,p_urgency:'urgent',
   p_situation:'Synthetic animal rescue requiring human-coordinated urgent assistance.',
   p_pickup_area:'Synthetic Mumbai QA staging area'},owner.token);
  pass('score '+expected+' coordinator can create Emergency SOS request',emergency.ok&&typeof emergency.data==='string');
  if(!emergency.ok)throw Error('Emergency request failed at score '+expected+': '+JSON.stringify(emergency.data));
  const assigned=await rpc('vfh_admin_advance_rescue_emergency',{p_emergency:emergency.data,p_next_state:'assigned',
   p_provider:providerId,p_evidence:'Synthetic verified provider assignment; no external dispatch occurred'},admin.token);
  pass('score '+expected+' case can be assigned to verified available provider',assigned.ok&&assigned.data===true);
  if(!assigned.ok)throw Error('Provider assignment failed at score '+expected+': '+JSON.stringify(assigned.data));
 }
 pass('Trust Score does not gate Emergency SOS or verified provider assignment',true);
 console.log('B13 TRUST SCORE / EMERGENCY INDEPENDENCE '+n+' PASSED; disposable local Supabase only; no real dispatch');
})().catch(e=>{console.error('FAIL B13 TRUST INDEPENDENCE '+String(e.stack||e));process.exitCode=1});
