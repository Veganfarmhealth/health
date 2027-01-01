/* B-10: genuine isolated GoTrue, PostgREST and audited rescue coordination. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Refusing hosted emergency QA');
let passed=0;function pass(name,condition){assert.ok(condition,name);console.log('PASS B10 '+name);passed++}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
 Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
 ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){
 const email='qa-b10-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(u.ok,'Create synthetic '+label);
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(s.ok&&s.data?.access_token,'Genuine local JWT');
 return{id:u.data.id,token:s.data.access_token,email,password};
}
(async()=>{
 const [rescuer,other,admin]=await Promise.all(['rescuer','other','admin'].map(user));
 const administrator=await req('/rest/v1/admin_users','POST',{user_id:admin.id},service);
 assert.ok(administrator.ok,'Synthetic admin provisioned');
 const rescue=await rpc('register_ownerless_rescue_animal',{
 p_species:'Dog',p_label:'Synthetic B10 rescue patient',p_nonce:randomUUID()},rescuer.token);
 assert.ok(rescue.ok&&/^[a-f0-9-]{36}$/.test(rescue.data),'QA rescue identity');
 const args={p_rescue:rescue.data,p_urgency:'urgent',
 p_situation:'Synthetic unowned dog needs humane assistance from a verified service.',
 p_pickup_area:'Synthetic Area, Mumbai, Maharashtra'};
 pass('anonymous cannot initiate private emergency',!(await rpc('vfh_request_rescue_emergency',args,anon)).ok);
 pass('unrelated customer cannot initiate another rescue case',!(await rpc('vfh_request_rescue_emergency',args,other.token)).ok);
 pass('unsupported severity rejected',!(await rpc('vfh_request_rescue_emergency',{...args,p_urgency:'auto_dispatch'},rescuer.token)).ok);
 const created=await rpc('vfh_request_rescue_emergency',args,rescuer.token);
 pass('rescuer creates private coordination request',created.ok&&/^[0-9a-f-]{36}$/.test(created.data));
 const id=created.data;
 pass('duplicate active rescue request prevented',!(await rpc('vfh_request_rescue_emergency',args,rescuer.token)).ok);
 const mine=await rpc('vfh_my_rescue_emergencies',{},rescuer.token);
 pass('current coordinator views own request',mine.ok&&mine.data?.some(x=>x.id===id&&x.state==='requested'));
 const foreign=await rpc('vfh_my_rescue_emergencies',{},other.token);
 pass('other account cannot enumerate private cases',foreign.ok&&foreign.data?.length===0);
 const exposed=await req('/rest/v1/vfh_rescue_emergency_requests?select=*','GET',undefined,other.token);
 pass('no direct REST access to private locations',!exposed.ok);
 const provider=await req('/rest/v1/healthcare_network_providers?select=id','POST',{
  category:'animal_ambulance',name:'Synthetic Rescue Transport QA',description:'Synthetic test listing',
  address:'Testing Street 123',city:'Mumbai',state:'Maharashtra',pin_code:'400001',
  approved:true,published:true,active:true,reviewed_by:admin.id,verified_at:new Date().toISOString()},service);
 assert.ok(provider.ok&&provider.data?.length===1,JSON.stringify(provider.data));const providerId=provider.data[0].id;
 const assignment={p_emergency:id,p_next_state:'assigned',p_provider:providerId,
 p_evidence:'Provider contacted and confirmed through synthetic isolated QA'};
 pass('admin cannot assign provider without current verified availability',
  !(await rpc('vfh_admin_advance_rescue_emergency',assignment,admin.token)).ok);
 const availability={p_provider:providerId,p_state:'available',p_minutes:15,
 p_note:'Direct synthetic provider availability confirmation for isolated test'};
 pass('nonadmin cannot declare provider available',
  !(await rpc('vfh_admin_set_rescue_availability',availability,other.token)).ok);
 pass('admin rejects invalid stale availability window',
  !(await rpc('vfh_admin_set_rescue_availability',{...availability,p_minutes:10080},admin.token)).ok);
 const marked=await rpc('vfh_admin_set_rescue_availability',availability,admin.token);
 pass('admin records short-lived manually verified availability',marked.ok&&marked.data===true);
 const board=await rpc('vfh_admin_rescue_provider_board',{},admin.token);
 pass('verified provider appears with current availability',board.ok&&board.data?.some(p=>p.id===providerId&&p.availability==='available'));
 const directory=await rpc('vfh_rescue_directory',{p_city:'Mumbai'},rescuer.token);
 pass('verified city directory returns confirmed provider',directory.ok&&directory.data.some(p=>p.id===providerId&&p.availability==='available'));
 pass('directory excludes different city', (await rpc('vfh_rescue_directory',{p_city:'Other synthetic city'},rescuer.token)).data.length===0);
 pass('anonymous directory denied',!(await rpc('vfh_rescue_directory',{p_city:'Mumbai'},anon)).ok);
 pass('foreign escalation denied',!(await rpc('vfh_escalate_rescue',{p_emergency:id,p_reason:'Synthetic unauthorized escalation'},other.token)).ok);
 pass('owner escalation recorded', (await rpc('vfh_escalate_rescue',{p_emergency:id,p_reason:'Synthetic owner requests administrator intervention'},rescuer.token)).ok);
 pass('duplicate escalation throttled', !(await rpc('vfh_escalate_rescue',{p_emergency:id,p_reason:'Synthetic duplicate escalation request'},rescuer.token)).ok);
 const assigned=await rpc('vfh_admin_advance_rescue_emergency',assignment,admin.token);
 pass('admin assigns verified available provider',assigned.ok&&assigned.data===true);
 pass('ordinary rescuer cannot forge provider acceptance',
  !(await rpc('vfh_admin_advance_rescue_emergency',{p_emergency:id,p_next_state:'accepted',p_provider:null,p_evidence:'Forged dispatch confirmation by customer'},rescuer.token)).ok);
 const afterAssign=await rpc('vfh_my_rescue_emergencies',{},rescuer.token);
 pass('coordinator sees assigned provider only after verified step',
  afterAssign.ok&&afterAssign.data?.some(x=>x.id===id&&x.state==='assigned'&&x.provider_name==='Synthetic Rescue Transport QA'));
 const accepted=await rpc('vfh_admin_advance_rescue_emergency',{
 p_emergency:id,p_next_state:'accepted',p_provider:null,
 p_evidence:'Synthetic QA provider confirmed acceptance through direct human contact'},admin.token);
 pass('administrator documents actual acknowledged acceptance',accepted.ok&&accepted.data===true);
 pass('unaccepted case cancellation route blocked after response acceptance',
  !(await rpc('vfh_cancel_rescue_emergency',{p_emergency:id,p_reason:'Synthetic inappropriate cancellation'},rescuer.token)).ok);
 const resolved=await rpc('vfh_admin_advance_rescue_emergency',{
 p_emergency:id,p_next_state:'resolved',p_provider:null,
 p_evidence:'Synthetic QA coordination finished; not evidence of medical recovery'},admin.token);
 pass('administrator closes human-confirmed coordination',resolved.ok&&resolved.data===true);
 pass('resolved case cannot be assigned again',
  !(await rpc('vfh_admin_advance_rescue_emergency',assignment,admin.token)).ok);
 const second=await rpc('vfh_request_rescue_emergency',args,rescuer.token);
 pass('new request allowed after closure',second.ok&&second.data!==id);
 pass('unrelated user cannot cancel coordinator request',
  !(await rpc('vfh_cancel_rescue_emergency',{p_emergency:second.data,p_reason:'Unauthorized cancellation'},other.token)).ok);
 const cancelled=await rpc('vfh_cancel_rescue_emergency',{
 p_emergency:second.data,p_reason:'Synthetic rescue coordinator requested cancellation'},rescuer.token);
 pass('coordinator can cancel pending request',cancelled.ok&&cancelled.data===true);
 const events=await req('/rest/v1/vfh_rescue_emergency_events?select=*','GET',undefined,rescuer.token);
 pass('private event audit not enumerable by client',!events.ok);
 await upgradeToAal2(admin,anon);
 const suspended=await rpc('decide_health_account_enforcement',{
 p_target_user:rescuer.id,p_new_status:'suspended',
 p_reason:'Synthetic B10 QA restricted existing user JWT'},admin.token);
 pass('administrator suspended synthetic coordinator',suspended.ok&&suspended.data===true);
 pass('suspended existing JWT cannot create rescue case',
  !(await rpc('vfh_request_rescue_emergency',args,rescuer.token)).ok);
 console.log('B10 RESCUE COORDINATION '+passed+' PASSED on disposable local Supabase; no actual ambulance dispatched');
})().catch(e=>{console.error('FAIL B10 '+String(e.stack||e));process.exitCode=1});
