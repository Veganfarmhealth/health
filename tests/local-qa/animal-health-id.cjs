/* Feature 12 Stage 1A: genuine local Supabase Auth and owner privacy; no hosted data. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Local keys required');
let passed=0;function pass(s,b){assert.ok(b,s);passed++;console.log('PASS animal health ID '+s)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',
  Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const txt=await r.text();let data=null;try{data=JSON.parse(txt)}catch{}
 return {ok:r.ok,status:r.status,data};
}
const db=(table,method='GET',body,token=anon,q='?select=*')=>req('/rest/v1/'+table+q,method,body,token);
const rpc=(name,body,token)=>req('/rest/v1/rpc/'+name,'POST',body,token);
async function user(label){
 const email='vfh-animal-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(u.ok,'Create isolated local user');
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(s.ok&&s.data?.access_token,'Get genuine Supabase Auth session');
 return {id:u.data.id,token:s.data.access_token};
}
async function main(){
 const [owner,other]=await Promise.all([user('owner'),user('other')]);
 const a=await db('customer_animals','POST',{name:'Synthetic Animal A',species:'Dog'},owner.token);
 assert.ok(a.ok&&a.data?.length===1,'Owner creates synthetic animal');
 const b=await db('customer_animals','POST',{name:'Synthetic Animal B',species:'Cat'},other.token);
 assert.ok(b.ok&&b.data?.length===1,'Other user creates their own animal');
 const animal=a.data[0].id;
 pass('anonymous caller cannot issue an ID',!(await rpc('issue_animal_health_id',{p_animal_id:animal},anon)).ok);
 pass('other owner cannot issue an ID for this animal',!(await rpc('issue_animal_health_id',{p_animal_id:animal},other.token)).ok);
 const one=await rpc('issue_animal_health_id',{p_animal_id:animal},owner.token);
 pass('owner receives valid randomized stable ID',one.ok&&/^VFH-[A-F0-9]{32}$/.test(one.data));
 const two=await rpc('issue_animal_health_id',{p_animal_id:animal},owner.token);
 pass('repeating ID issuance returns same stable ID',two.ok&&one.data===two.data);
 const outside=await db('animal_health_ids','GET',undefined,other.token,'?select=health_id&animal_id=eq.'+animal);
 pass('other customer cannot read animal identifier',outside.ok&&outside.data.length===0);
 const own=await db('animal_health_ids','GET',undefined,owner.token,'?select=health_id&animal_id=eq.'+animal);
 pass('owner can privately read own animal ID',own.ok&&own.data.length===1&&own.data[0].health_id===one.data);
 const all=await db('animal_health_ids','GET',undefined,anon);
 pass('anonymous cannot enumerate animal IDs',!all.ok||all.data.length===0);
 const direct=await db('animal_health_ids','POST',{animal_id:animal,health_id:'VFH-'+'A'.repeat(32),issued_by:other.id},other.token);
 pass('client cannot forge a health ID',!direct.ok);
 const update=await db('animal_health_ids','PATCH',{health_id:'VFH-'+'B'.repeat(32)},owner.token,'?animal_id=eq.'+animal);
 pass('owner cannot directly rewrite stable health ID',!update.ok);
 const different=await rpc('issue_animal_health_id',{p_animal_id:b.data[0].id},other.token);
 pass('distinct animal has distinct stable ID',different.ok&&different.data!==one.data);
 const unrelated=await db('animal_health_ids','GET',undefined,owner.token,'?select=health_id&animal_id=eq.'+b.data[0].id);
 pass('owner cannot read unrelated animal identifier',unrelated.ok&&unrelated.data.length===0);
 console.log('FEATURE12 ANIMAL ID TOTAL '+passed+' PASSED: local Auth and owner privacy');
}
main().catch(err=>{console.error('FAIL animal ID QA '+String(err?.message||'unknown').replace(/VFH-[A-F0-9]{32}/g,'[REDACTED_ID]'));process.exitCode=1});
