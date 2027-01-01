/* B-40: prove vet-assistant rejects oversized chunked JSON before buffering/decoding.
 * Uses genuine disposable local GoTrue identity; inference remains disabled.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const root='http://127.0.0.1:54321',endpoint=root+'/functions/v1/vet-assistant';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error('Hosted AI endpoint test refused');
let checks=0;function pass(label,ok){assert.ok(ok,label);checks++;console.log('PASS B40 AI body limit '+label)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(root+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
  ...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}return{ok:r.ok,status:r.status,data};
}
(async()=>{
 const email='qa-b40-ai-stream-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const made=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(made.ok&&made.data?.id);
 const login=await api('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(login.ok&&login.data?.access_token);
 const token=login.data.access_token;
 let sent=0,cancelled=false;
 const body=new ReadableStream({async pull(controller){
  if(sent===0){const first=Buffer.from('{"species":"Dog","language":"en","message":"oversized stream","consent":true}');controller.enqueue(first);sent+=first.length;}
  else{const chunk=Buffer.alloc(16*1024,32);controller.enqueue(chunk);sent+=chunk.length;}
  await new Promise(resolve=>setTimeout(resolve,2));
 },cancel(){cancelled=true;}});
 const abort=new AbortController();let timer;
 const pending=fetch(endpoint,{method:'POST',headers:{apikey:anon,Authorization:'Bearer '+token,'Content-Type':'application/json'},body,duplex:'half',signal:abort.signal})
  .then(async r=>{let result;try{result=await r.json()}catch{}return{status:r.status,result};})
  .catch(error=>({error:String(error)}));
 const timeout=new Promise(resolve=>{timer=setTimeout(()=>{abort.abort();resolve({timeout:true});},10000);});
 const oversized=await Promise.race([pending,timeout]);clearTimeout(timer);
 pass('never-ending chunked JSON without Content-Length returns HTTP 413 before timeout',
  oversized.status===413&&!oversized.timeout&&oversized.result?.error==='Payload too large');
 pass('server stops the oversized JSON stream before 32 MiB are sent',
  sent>0&&sent<32*1024*1024);
 const normal=await fetch(endpoint,{method:'POST',headers:{apikey:anon,Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({species:'Dog',language:'en',message:'My dog is eating less today',consent:true})});
 const response=await normal.json();
 pass('bounded valid request still reaches the disabled-by-default safe response',normal.status===200&&response.inference==='disabled'&&response.clinical_review_required===true);
 pass('valid response does not claim diagnosis or prescription',response.status==='unavailable'&&response.emergency===false);
 console.log('B40 VET ASSISTANT STREAM LIMIT '+checks+' PASSED; no AI inference or clinical advice enabled');
})().catch(error=>{console.error('FAIL B40 AI body limit '+String(error.stack||error));process.exitCode=1});
