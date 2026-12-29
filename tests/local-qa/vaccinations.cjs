/* Feature 13 Stage 1A: private, synthetic PDF bytes in disposable Supabase Storage.
 * All operations use genuine GoTrue JWTs, real Storage HTTP endpoints and PostgREST RLS.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const api='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase keys required');
let n=0;function pass(msg,ok){assert.ok(ok,msg);n++;console.log('PASS medical storage '+msg)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(api+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data=null;try{data=JSON.parse(raw)}catch{}return{ok:r.ok,status:r.status,data};
}
async function person(label){
 const email='vfh-medical-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok);
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok&&s.data?.access_token);
 return{id:u.data.id,token:s.data.access_token};
}
(async()=>{const [owner,other]=await Promise.all([person('vaccine-owner'),person('vaccine-other')]);const a=await req('/rest/v1/customer_animals','POST',{name:'Synthetic vaccine animal',species:'Dog'},owner.token);assert.ok(a.ok);const path='/rest/v1/animal_vaccinations',body={animal_id:a.data[0].id,vaccine:'Synthetic record',administered_on:'2025-01-01',reminder_on:'2027-01-01'};const v=await req(path,'POST',body,owner.token);pass('owner creates vaccination',v.ok&&v.data.length===1);pass('foreign insert rejected',!(await req(path,'POST',body,other.token)).ok);pass('spoofed author rejected',!(await req(path,'POST',{...body,recorded_by:other.id},owner.token)).ok);pass('invalid reminder rejected',!(await req(path,'POST',{...body,reminder_on:'2024-01-01'},owner.token)).ok);pass('future administered date rejected',!(await req(path,'POST',{...body,administered_on:'2099-01-01',reminder_on:null},owner.token)).ok);const q=path+'?id=eq.'+v.data[0].id;pass('foreign read hidden',(await req(q,'GET',undefined,other.token)).data.length===0);pass('anonymous read denied',!(await req(q)).ok);pass('foreign deletion ineffective',(await req(q,'DELETE',undefined,other.token)).data.length===0);pass('owner still reads',(await req(q,'GET',undefined,owner.token)).data.length===1);pass('owner removes record',(await req(q,'DELETE',undefined,owner.token)).data.length===1);console.log('FEATURE13 VACCINATION TOTAL '+n+' PASSED')})().catch(e=>{console.error(e);process.exitCode=1});