/* A-11 Trust Score stage 1: disposable local GoTrue and PostgREST QA only. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Refusing hosted score QA');
let n=0;function pass(name,condition){assert.ok(condition,name);console.log('PASS A11 TRUST '+name);n++}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,data,status:r.status};
}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){
 const email='qa-trust-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(u.ok,JSON.stringify(u.data));
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(s.ok&&s.data?.access_token);
 return {id:u.data.id,email,password,token:s.data.access_token};
}
(async()=>{
 const [actor,...accounts]=await Promise.all(['admin','baseline','zero','forty','fortyone','seventy','seventyone','hundred','floor','ceiling','restricted'].map(user));
 const me=accounts[0];
 const initial=await rpc('vfh_my_trust_score',{},me.token);
 pass('starts at exactly 60 percent neutral',initial.ok&&initial.data?.score===60&&initial.data?.classification==='Neutral reliability');
 pass('no score change on an unverified account',initial.data?.history_count===0&&initial.data?.history?.length===0);
 pass('emergency independence disclosed',initial.data?.emergency_eligible_independent===true);
 pass('anonymous cannot read private score',!(await rpc('vfh_my_trust_score',{},anon)).ok);
 pass('no direct score history access',(await req('/rest/v1/vfh_trust_score_events?select=*','GET',undefined,me.token)).ok===false);
 pass('user cannot forge event',(await req('/rest/v1/vfh_trust_score_events','POST',{
   account_id:me.id,event_kind:'independent_correction',delta:40,decided_by:actor.id,
   private_reason:'Attempted score change by an unauthorized customer'},me.token)).ok===false);
 // Only disposable service-role synthetic fixture data tests boundary classification.
 // No authenticated score-write RPC is enabled by this migration.
 const examples=[
  {a:accounts[1],delta:-60,score:0,category:'Low reliability'},
  {a:accounts[2],delta:-20,score:40,category:'Low reliability'},
  {a:accounts[3],delta:-19,score:41,category:'Neutral reliability'},
  {a:accounts[4],delta:10,score:70,category:'Neutral reliability'},
  {a:accounts[5],delta:11,score:71,category:'Good reliability'},
  {a:accounts[6],delta:40,score:100,category:'Good reliability'},
  {a:accounts[7],delta:-100,score:0,category:'Low reliability'},
  {a:accounts[8],delta:100,score:100,category:'Good reliability'}
 ];
 for(const sample of examples){
  const row=await req('/rest/v1/vfh_trust_score_events?select=id','POST',{
   account_id:sample.a.id,event_kind:'independent_correction',delta:sample.delta,
   decided_by:actor.id,private_reason:'Synthetic independent correction strictly for disposable classification QA'},service);
  assert.ok(row.ok&&row.data?.length===1,JSON.stringify(row.data));
  const own=await rpc('vfh_my_trust_score',{},sample.a.token);
  pass('classification '+sample.score+' / '+sample.category,own.ok&&own.data?.score===sample.score&&own.data?.classification===sample.category);
  pass('history visible only to account '+sample.score,own.data?.history_count===1&&own.data?.history?.[0]?.delta===sample.delta&&!('private_reason' in own.data.history[0]));
  pass('emergency remains independent at '+sample.score,own.data?.emergency_eligible_independent===true);
 }
 const after=await rpc('vfh_my_trust_score',{},me.token);
 pass('other account events never leak',after.ok&&after.data?.score===60&&after.data?.history_count===0);
 const admin=await req('/rest/v1/admin_users','POST',{user_id:actor.id},service);assert.ok(admin.ok);
 const aal1=actor.token;
 await upgradeToAal2(actor,anon);
 const restricted=accounts[9];
 const deniedAal1=await rpc('decide_health_account_enforcement',{
  p_target_user:restricted.id,p_new_status:'suspended',
  p_reason:'AAL1 password-only administrator must be rejected'},aal1);
 pass('AAL1 administrator cannot suspend account',!deniedAal1.ok);
 const denied=await rpc('decide_health_account_enforcement',{
  p_target_user:restricted.id,p_new_status:'suspended',
  p_reason:'Synthetic score regression account restriction in disposable QA'},actor.token);
 pass('administrator can suspend synthetic account',denied.ok&&denied.data===true);
 const blocked=await rpc('vfh_my_trust_score',{},restricted.token);
 pass('restricted existing JWT cannot read private score',blocked.ok&&blocked.data?.available===false);
 console.log('A11 TRUST SCORE QA '+n+' PASSED using disposable GoTrue and Postgres');
})().catch(e=>{console.error('FAIL A11 TRUST '+String(e.stack||e));process.exitCode=1});
