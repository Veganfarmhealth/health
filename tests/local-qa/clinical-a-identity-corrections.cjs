/* Feature 12: authenticated audit regression against disposable Supabase only. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase keys required');
let passed=0;const pass=(name,ok)=>{assert.ok(ok,name);console.log('PASS animal identity correction '+name);passed++};
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',
 ...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
async function user(tag){
 const email='qa-identity-a-'+tag+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const r=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(r.ok);
 const a=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(a.ok&&a.data.access_token);
 return{id:r.data.id,token:a.data.access_token};
}
const rpc=(name,payload,token)=>api('/rest/v1/rpc/'+name,'POST',payload,token);
(async()=>{
 const [owner,outsider]=await Promise.all([user('owner'),user('outsider')]);
 const a=await api('/rest/v1/customer_animals?select=id,name,species','POST',
  {name:'Synthetic Patient',species:'Dog'},owner.token);
 assert.ok(a.ok&&a.data.length===1);const animal=a.data[0].id;
 const stable=await rpc('issue_animal_health_id',{p_animal_id:animal},owner.token);
 assert.ok(stable.ok&&/^VFH-[A-F0-9]{32}$/.test(stable.data));
 const correction={p_animal:animal,p_name:'Synthetic Patient Corrected',p_species:'Dog',p_breed:'Indie',
   p_age_months:12,p_dob:null,p_sex:'unknown',p_marks:'White ear spot'};
 pass('anonymous correction rejected',!(await rpc('correct_animal_identity',correction,anon)).ok);
 pass('stranger cannot correct another owner animal',!(await rpc('correct_animal_identity',correction,outsider.token)).ok);
 pass('age and birth date cannot both be set',!(await rpc('correct_animal_identity',
  {...correction,p_dob:'2025-01-01'},owner.token)).ok);
 pass('current owner corrects identity atomically',(await rpc('correct_animal_identity',correction,owner.token)).data===true);
 const rows=await api('/rest/v1/animal_identity_correction_audit?select=actor_id,previous_identity,corrected_identity&animal_id=eq.'+animal, 'GET',undefined,owner.token);
 pass('immutable audit captures genuine owner and before/after values',rows.ok&&rows.data.length===1
 &&rows.data[0].actor_id===owner.id&&rows.data[0].previous_identity.name==='Synthetic Patient'
 &&rows.data[0].corrected_identity.breed==='Indie');
 pass('repeating identical correction creates no false history',(await rpc('correct_animal_identity',correction,owner.token)).ok
 &&(await api('/rest/v1/animal_identity_correction_audit?select=id&animal_id=eq.'+animal,'GET',undefined,owner.token)).data.length===1);
 const direct=await api('/rest/v1/customer_animals?id=eq.'+animal+'&select=id','PATCH',
 {identifying_marks:'White ear and tail spots'},owner.token);
 pass('legacy owner PATCH remains supported and audited',direct.ok&&direct.data.length===1);
 const history=await api('/rest/v1/animal_identity_correction_audit?select=actor_id,corrected_identity&animal_id=eq.'+animal,'GET',undefined,owner.token);
 pass('legacy PATCH also creates accountable audit row',history.ok&&history.data.length===2&&history.data.some(x=>x.corrected_identity.identifying_marks==='White ear and tail spots'));
 const stranger=await api('/rest/v1/animal_identity_correction_audit?select=id','GET',undefined,outsider.token);
 pass('unrelated account cannot enumerate correction audit',stranger.ok&&stranger.data.length===0);
 pass('anonymous cannot read audit',!(await api('/rest/v1/animal_identity_correction_audit?select=id','GET',undefined,anon)).ok);
 pass('direct audit forgery blocked',!(await api('/rest/v1/animal_identity_correction_audit','POST',{animal_id:animal,previous_identity:{},corrected_identity:{}},owner.token)).ok);
 pass('direct audit deletion blocked',!(await api('/rest/v1/animal_identity_correction_audit?id=eq.1','DELETE',undefined,owner.token)).ok);
 const same=await rpc('issue_animal_health_id',{p_animal_id:animal},owner.token);
 pass('correction never rotates permanent Animal Health ID',same.ok&&same.data===stable.data);
 console.log('FEATURE12 IDENTITY CORRECTION TOTAL '+passed+' PASSED');
})().catch(e=>{console.error('FAIL identity correction '+String(e.stack||e));process.exitCode=1});
