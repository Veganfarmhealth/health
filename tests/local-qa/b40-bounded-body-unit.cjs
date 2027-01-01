/* B-40 unit regression for the exact shared Edge request-body reader.
 * Infinite local ReadableStreams prove the byte cap cancels without waiting for EOF.
 */
const assert=require('node:assert/strict');
(async()=>{
 const {boundedText,boundedFormData}=await import('../../supabase/functions/_shared/bounded-body.mjs');
 function stream(prefix){
  let sent=0,cancelled=false;
  const body=new ReadableStream({async pull(controller){
   if(sent===0){controller.enqueue(prefix);sent+=prefix.length;}
   else{const chunk=Buffer.alloc(16*1024,65);controller.enqueue(chunk);sent+=chunk.length;}
   await new Promise(resolve=>setTimeout(resolve,2));
  },cancel(){cancelled=true;}});
  return{body,get sent(){return sent;},get cancelled(){return cancelled;}};
 }
 async function bounded(promise){
  let timer;const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve({timeout:true}),3000);});
  const result=await Promise.race([promise,timeout]);clearTimeout(timer);return result;
 }
 const textStream=stream(Buffer.from('{"species":"Dog","language":"en","message":"oversized","consent":true}'));
 const textRequest=new Request('http://127.0.0.1/b40-text',{method:'POST',body:textStream.body,duplex:'half'});
 const textResult=await bounded(boundedText(textRequest,12000));
 assert.equal(textResult.kind,'too_large','boundedText must reject before waiting for stream EOF');
 await new Promise(resolve=>setTimeout(resolve,20));
 assert.ok(textStream.sent<1024*1024,'boundedText must stop reading well before 1 MiB');
 assert.ok(textStream.cancelled,'boundedText must cancel its source stream');
 console.log('PASS shared boundedText cancels infinite chunked JSON stream');

 const boundary='----b40-unit-boundary';
 const prefix=Buffer.from('--'+boundary+'\\r\\nContent-Disposition: form-data; name="file"; filename="x.pdf"\\r\\nContent-Type: application/pdf\\r\\n\\r\\n');
 const formStream=stream(prefix);
 const formRequest=new Request('http://127.0.0.1/b40-form',{method:'POST',
  headers:{'Content-Type':'multipart/form-data; boundary='+boundary},body:formStream.body,duplex:'half'});
 const formResult=await bounded(boundedFormData(formRequest,12000));
 assert.equal(formResult.kind,'too_large','boundedFormData must reject before waiting for stream EOF');
 await new Promise(resolve=>setTimeout(resolve,20));
 assert.ok(formStream.sent<1024*1024,'boundedFormData must stop reading well before 1 MiB');
 assert.ok(formStream.cancelled,'boundedFormData must cancel its source stream');
 console.log('PASS shared boundedFormData cancels infinite chunked multipart stream');
 console.log('B40 SHARED REQUEST READER UNIT REGRESSION 6 ASSERTIONS PASSED');
})().catch(error=>{console.error('FAIL B40 shared bounded request reader '+String(error.stack||error));process.exitCode=1});
