/* Contract tests with stubbed HTTP; does NOT call Cloudflare or use tokens. */
const assert=require('node:assert/strict');
(async()=>{
 const {createCloudflareAdapter}=await import('../supabase/functions/vet-assistant/cloudflare-adapter.ts');
 let passed=0;const pass=(name,b)=>{assert.ok(b,name);passed++;console.log('PASS Cloudflare adapter '+name)};
 const config={accountId:'a'.repeat(32),apiToken:'SYNTHETIC-QA-NO-CREDENTIAL',model:'@cf/test-org/free-model'};
 const requests=[];
 const adapter=createCloudflareAdapter(config,async(url,options)=>{
  requests.push({url,...options});
  return new Response(JSON.stringify({success:true,result:{response:'Please contact a qualified veterinarian for an examination.'}}),{status:200,headers:{'Content-Type':'application/json'}});
 });
 const message={species:'Dog',language:'hinglish',message:'My dog is vomiting phone +919876543210',turns:[{role:'user',content:'My email example@example.com and coordinates 19.075983,72.877756'}]};
 const output=await adapter.infer(message);
 pass('adapter parses configured model response',output.includes('veterinarian'));
 pass('only approved Cloudflare API host is used',requests[0].url.startsWith('https://api.cloudflare.com/client/v4/accounts/'));
 const payload=JSON.parse(requests[0].body);
 pass('server hard caps generated tokens',payload.max_tokens===140);
 pass('conversation history bounded to supported roles',payload.messages.length===3);
 pass('phone numbers omitted from external request',!requests[0].body.includes('9876543210'));
 pass('email omitted from external request',!requests[0].body.includes('example@example.com'));
 pass('GPS coordinates omitted from external request',!requests[0].body.includes('19.075983'));
 pass('Hinglish instructions included',payload.messages[0].content.includes('Hinglish'));
 let invalid=false;try{createCloudflareAdapter({...config,accountId:'bad'},async()=>new Response())}catch{invalid=true}
 pass('invalid Cloudflare account configuration denied',invalid);
 invalid=false;try{createCloudflareAdapter({...config,model:'@cf/invalid'},async()=>new Response())}catch{invalid=true}
 pass('unvalidated model denied',invalid);
 let outage=false;try{await createCloudflareAdapter(config,async()=>new Response('{}',{status:503})).infer(message)}catch{outage=true}
 pass('provider outage produces safe failure',outage);
 console.log('CLOUDFLARE ADAPTER CONTRACT TOTAL '+passed+' PASSED; mock HTTP only, genuine inference remains disabled');
})().catch(e=>{console.error('FAIL Cloudflare adapter '+String(e?.message||e));process.exitCode=1});
