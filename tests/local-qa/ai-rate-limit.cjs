/* Real disposable Supabase Auth and Postgres authorization for AI rate budget.
 * No paid AI, external provider, user medical data or production DB access.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local keys required');
async function call(path,method='GET',body,token=anon){
 const resp=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;try{data=await resp.json()}catch{}
 return{ok:resp.ok,status:resp.status,data};
}
async function user(label){
 const email='qa-limit-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const c=await call('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(c.ok,'Synthetic local identity created');
 const s=await call('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(s.ok&&s.data.access_token,'Genuine local JWT issued');
 const verify=await call('/auth/v1/user','GET',undefined,s.data.access_token);
 assert.ok(verify.ok&&verify.data.id===c.data.id,'JWT independently verified');
 return{id:c.data.id,token:s.data.access_token};
}
let n=0;function pass(label,good){assert.ok(good,label);console.log('PASS AI SQL quota '+label);n++}
(async()=>{
 const [one,two]=await Promise.all([user('first'),user('second')]);
 const rpc=token=>call('/rest/v1/rpc/vfh_ai_consume_quota','POST',{},token);
 pass('anonymous caller cannot consume quota',!(await rpc(anon)).ok);
 pass('direct counter read forbidden to customer',!(await call('/rest/v1/vfh_ai_rate_windows?select=*','GET',undefined,one.token)).ok);
 pass('direct counter write forbidden to customer',!(await call('/rest/v1/vfh_ai_rate_windows','POST',{user_id:one.id,window_kind:'utc_day',window_start:new Date().toISOString(),used:1},one.token)).ok);
 for(let i=1;i<=8;i++){
  const res=await rpc(one.token);
  pass('authorized request '+i+' of 8',res.ok&&res.data===true);
 }
 const denied=await rpc(one.token);
 pass('ninth same-user request denied atomically',!denied.ok&&/quota exceeded/i.test(denied.data?.message||''));
 const other=await rpc(two.token);
 pass('different user has isolated budget',other.ok&&other.data===true);
 const again=await rpc(one.token);
 pass('limit remains enforced on retry',!again.ok);
 console.log('FEATURE14 REAL LOCAL SQL RATE LIMIT '+n+' PASSED');
})().catch(e=>{console.error('FAIL AI SQL rate limit '+String(e.message||e));process.exitCode=1});
