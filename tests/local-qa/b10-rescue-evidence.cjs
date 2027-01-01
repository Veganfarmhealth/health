/* B-10 rescue evidence: genuine local GoTrue, private Edge Storage, fail-closed quarantine.
 * Never contacts a hosted environment. Synthetic test evidence only.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const root='http://127.0.0.1:54321',endpoint=root+'/functions/v1/rescue-evidence';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Local-only keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error('Hosted rescue evidence test refused');
let n=0;function pass(label,value){assert.ok(value,label);n++;console.log('PASS B10 EVIDENCE '+label)}
async function api(path,method='GET',payload,token=anon){
 const r=await fetch(root+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(payload===undefined?{}:{'Content-Type':'application/json'})},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>api('/rest/v1/rpc/'+name,'POST',args,token);
async function makeUser(label){
 const email='qa-b10-evidence-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(u.ok&&u.data?.id);
 const login=await api('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(login.ok&&login.data?.access_token);
 return{id:u.data.id,token:login.data.access_token};
}
const validPdf=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
async function upload({emergency,token,key=randomUUID(),bytes=validPdf,mime='application/pdf',filename='proof.pdf',description='Synthetic rescue intake evidence for authorization testing'}){
 const form=new FormData();
 form.set('emergency',emergency);form.set('request_key',key);
 form.set('description',description);
 form.set('file',new Blob([bytes],{type:mime}),filename);
 const r=await fetch(endpoint,{method:'POST',headers:{apikey:anon,Authorization:'Bearer '+token},body:form});
 let data;try{data=await r.json()}catch{}
 return{ok:r.ok,status:r.status,data};
}
async function oversizedChunkedUpload(emergency,token){
 const boundary='----vfh-b40-'+randomUUID();
 const prefix=Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="emergency"\r\n\r\n'+emergency+
  '\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="request_key"\r\n\r\n'+randomUUID()+
  '\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="description"\r\n\r\nOversized synthetic streaming upload test'+
  '\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="proof.pdf"\r\nContent-Type: application/pdf\r\n\r\n');
 let sent=0,cancelled=false;
 const body=new ReadableStream({async pull(controller){
  if(sent===0){controller.enqueue(prefix);sent+=prefix.length;}
  else{const chunk=Buffer.alloc(16*1024,65);controller.enqueue(chunk);sent+=chunk.length;}
  await new Promise(resolve=>setTimeout(resolve,2));
 },cancel(){cancelled=true;}});
 const abort=new AbortController();let timer;
 const pending=fetch(endpoint,{method:'POST',headers:{apikey:anon,Authorization:'Bearer '+token,'Content-Type':'multipart/form-data; boundary='+boundary},body,duplex:'half',signal:abort.signal})
  .then(async r=>{let data;try{data=await r.json()}catch{}return{ok:r.ok,status:r.status,data};})
  .catch(error=>({error:String(error)}));
 const timeout=new Promise(resolve=>{timer=setTimeout(()=>{abort.abort();resolve({timeout:true});},10000);});
 const result=await Promise.race([pending,timeout]);clearTimeout(timer);
 return{...result,bytesSent:sent,cancelled};
}

async function list(emergency,token,action='list'){
 const r=await fetch(endpoint+'?'+new URLSearchParams({emergency,action}),{
  headers:{apikey:anon,Authorization:'Bearer '+token}});
 let data;try{data=await r.json()}catch{}
 return{ok:r.ok,status:r.status,data};
}
(async()=>{
 const [owner,outsider,admin]=await Promise.all(['owner','unrelated','admin'].map(makeUser));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const animal=await rpc('register_ownerless_rescue_animal',{
  p_species:'Dog',p_label:'Synthetic B10 evidence animal',p_nonce:randomUUID()},owner.token);
 assert.ok(animal.ok);
 const req=await rpc('vfh_request_rescue_emergency',{
  p_rescue:animal.data,p_urgency:'urgent',
  p_situation:'Synthetic B10 secure evidence test only',
  p_pickup_area:'Synthetic Mumbai staging area'
 },owner.token);
 assert.ok(req.ok);const emergency=req.data;
 pass('anonymous cannot list evidence',!(await list(emergency,anon)).ok);
 pass('unrelated account cannot list case evidence',!(await list(emergency,outsider.token)).ok);
 const snapshot=async()=>{
  const metadata=await api('/rest/v1/vfh_rescue_evidence?select=id&emergency_id=eq.'+emergency,'GET',undefined,service);
  const objects=await api('/storage/v1/object/list/vfh-rescue-evidence-private','POST',{prefix:emergency+'/',limit:100},service);
  assert.ok(metadata.ok&&Array.isArray(metadata.data),'Privileged metadata snapshot available');
  assert.ok(objects.ok&&Array.isArray(objects.data),'Privileged Storage snapshot available');
  return {metadata:metadata.data.length,objects:objects.data.length};
 };
 const initial=await snapshot();
 assert.deepEqual(initial,{metadata:0,objects:0},'Fresh case has no evidence side effects');
 const denied=await upload({emergency,token:outsider.token});
 pass('unrelated account cannot upload evidence',denied.status===403);
 pass('denied upload response contains only generic authorization error',
  denied.data?.error==='Current case authorization or session denied'&&Object.keys(denied.data).length===1);
 const after=await snapshot();
 pass('unauthorized upload creates no metadata or Storage objects',after.metadata===0&&after.objects===0);
 const before=await list(emergency,owner.token);
 const authorization=await rpc('can_access_vfh_rescue_evidence',{p_emergency:emergency,p_action:'list'},owner.token);
 console.log('B11 redacted owner list diagnostic '+JSON.stringify({
  status:before.status,ok:before.ok,
  responseType:before.data===null?'null':typeof before.data,
  hasEvidence:Array.isArray(before.data?.evidence),
  evidenceCount:Array.isArray(before.data?.evidence)?before.data.evidence.length:null,
  authorizationStatus:authorization.status,authorizationAllowed:authorization.data===true
 }));
 pass('authorized owner starts with empty private evidence list',before.ok&&Array.isArray(before.data?.evidence)&&before.data.evidence.length===0);
 pass('invalid actual file signature rejected',(await upload({emergency,token:owner.token,bytes:Buffer.from('not a PDF')})).status===415);
 pass('mismatched extension and MIME rejected',(await upload({emergency,token:owner.token,filename:'proof.png'})).status===415);
 pass('oversized evidence rejected',[400,413].includes((await upload({emergency,token:owner.token,bytes:Buffer.alloc(5242881,65)})).status));
 const streamed=await oversizedChunkedUpload(emergency,owner.token);
 pass('chunked multipart body without Content-Length is bounded before form parsing',streamed.status===413&&!streamed.timeout&&streamed.bytesSent>0&&streamed.bytesSent<32*1024*1024);
 const afterStream=await snapshot();
 pass('oversized streamed evidence creates no metadata or Storage objects',afterStream.metadata===0&&afterStream.objects===0);
 pass('empty evidence rejected',(await upload({emergency,token:owner.token,bytes:Buffer.alloc(0)})).status===400);
 pass('declared MIME mismatch rejected',(await upload({emergency,token:owner.token,mime:'image/png'})).status===415);
 pass('truncated PNG rejected',(await upload({emergency,token:owner.token,bytes:Buffer.from([137,80,78,71,13,10,26,10]),mime:'image/png',filename:'proof.png'})).status===415);
 pass('truncated JPEG rejected',(await upload({emergency,token:owner.token,bytes:Buffer.from([255,216,255,0,0,0,0,0]),mime:'image/jpeg',filename:'proof.jpg'})).status===415);
 const rejected=await snapshot();
 pass('invalid file attempts leave no reservations or objects',rejected.metadata===0&&rejected.objects===0);
 const key=randomUUID();
 const good=await upload({emergency,token:owner.token,key});
 pass('genuine private object uploaded and quarantined',good.status===201&&good.data?.state==='quarantined'&&!!good.data.id);
 const repeat=await upload({emergency,token:owner.token,key});
 pass('identical submission returns existing record',repeat.ok&&repeat.data?.id===good.data.id&&repeat.data.reused===true);
 const mismatch=await upload({emergency,token:owner.token,key,description:'Different synthetic details are not an identical retry'});
 pass('retry key description mismatch denied',!mismatch.ok);
 const details=await list(emergency,owner.token);
 pass('owner sees quarantined metadata without object path or digest',
  details.ok&&details.data.evidence.length===1&&
  details.data.evidence[0].state==='quarantined'&&
  !JSON.stringify(details.data).includes('storage_path')&&
  !JSON.stringify(details.data).includes('sha256'));
 const adminView=await list(emergency,admin.token);
 pass('independent admin may review case-scoped quarantined metadata',
  adminView.ok&&adminView.data.evidence.length===1);
 pass('owner cannot download unreviewed evidence',(await list(emergency,owner.token,'download')).status===403);
 pass('administrator cannot bypass quarantine',(await list(emergency,admin.token,'download')).status===403);
 const metadata=await api('/rest/v1/vfh_rescue_evidence?select=storage_path,sha256&id=eq.'+good.data.id,
  'GET',undefined,service);
 assert.ok(metadata.ok&&metadata.data?.length===1);
 const objectPath=metadata.data[0].storage_path;
 const raw=await api('/storage/v1/object/vfh-rescue-evidence-private/'+objectPath,'GET',undefined,owner.token);
 pass('direct owner JWT Storage download denied',!raw.ok);
 const publicDownload=await api('/storage/v1/object/public/vfh-rescue-evidence-private/'+objectPath,'GET',undefined,anon);
 pass('private bucket never exposes public object URL',!publicDownload.ok);
 const signed=await api('/storage/v1/object/sign/vfh-rescue-evidence-private/'+objectPath,
  'POST',{expiresIn:300},owner.token);
 pass('direct signed URL minting denied',!signed.ok);
 const direct=await api('/rest/v1/vfh_rescue_evidence?select=*','GET',undefined,owner.token);
 pass('direct evidence metadata REST access denied',!direct.ok);
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=','base64');
 const pngResult=await upload({emergency,token:owner.token,bytes:png,mime:'image/png',filename:'proof.png'});
 pass('PNG fixture accepted into quarantine',pngResult.status===201&&pngResult.data?.state==='quarantined');
 const boundary=Buffer.concat([validPdf.subarray(0,validPdf.length-6),Buffer.alloc(5242880-validPdf.length,32),validPdf.subarray(validPdf.length-6)]);
 assert.equal(boundary.length,5242880);
 const boundaryResult=await upload({emergency,token:owner.token,bytes:boundary});
 pass('exact 5 MiB PDF signature fixture accepted into quarantine',boundaryResult.status===201&&boundaryResult.data?.state==='quarantined');
 const counts=await snapshot();
 pass('accepted fixtures and duplicate retry produce exactly three objects and records',counts.metadata===3&&counts.objects===3);
 const closedAnimal=await rpc('register_ownerless_rescue_animal',{
  p_species:'Dog',p_label:'Synthetic B13 closed rescue',p_nonce:randomUUID()},owner.token);
 assert.ok(closedAnimal.ok);
 const closedRequest=await rpc('vfh_request_rescue_emergency',{
  p_rescue:closedAnimal.data,p_urgency:'urgent',p_situation:'Synthetic B13 closed case evidence test',
  p_pickup_area:'Synthetic Mumbai staging area'},owner.token);
 assert.ok(closedRequest.ok);
 const closedId=closedRequest.data;
 const cancellation=await rpc('vfh_cancel_rescue_emergency',{
  p_emergency:closedId,p_reason:'Synthetic coordinator cancels pending case for closure test'},owner.token);
 assert.ok(cancellation.ok&&cancellation.data===true);
 pass('closed case rejects owner evidence upload',(await upload({emergency:closedId,token:owner.token})).status===403);
 pass('closed case rejects administrator evidence upload',(await upload({emergency:closedId,token:admin.token})).status===403);
 const closedMetadata=await api('/rest/v1/vfh_rescue_evidence?select=id&emergency_id=eq.'+closedId,'GET',undefined,service);
 const closedObjects=await api('/storage/v1/object/list/vfh-rescue-evidence-private','POST',{prefix:closedId+'/',limit:100},service);
 pass('closed case denial leaves no reservations or objects',closedMetadata.ok&&closedObjects.ok&&Array.isArray(closedMetadata.data)&&Array.isArray(closedObjects.data)&&closedMetadata.data.length===0&&closedObjects.data.length===0);
 pass('unrelated user cannot access populated case metadata',(await list(emergency,outsider.token)).status===403);
 const adminLogout=await api('/auth/v1/logout','POST',{},admin.token);
 assert.ok(adminLogout.ok);
 pass('previously authorized admin JWT loses evidence access after logout',!(await list(emergency,admin.token)).ok);
 const freshAdmin=await makeUser('enforcement-admin');
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:freshAdmin.id},service)).ok);
 const enforce=await rpc('decide_health_account_enforcement',{
  p_target_user:owner.id,p_new_status:'suspended',
  p_reason:'Synthetic B10 quarantine session enforcement verification'
 },freshAdmin.token);
 assert.ok(enforce.ok&&enforce.data===true);
 pass('existing suspended JWT cannot list quarantined evidence',!(await list(emergency,owner.token)).ok);
 pass('existing suspended JWT cannot upload additional evidence',!(await upload({emergency,token:owner.token})).ok);
 const revoke=await api('/auth/v1/logout','POST',{},outsider.token);
 assert.ok(revoke.ok);
 pass('invalidated session cannot access evidence service',!(await list(emergency,outsider.token)).ok);
 const audit=await api('/rest/v1/vfh_rescue_evidence?select=id,state&id=eq.'+good.data.id,'GET',undefined,service);
 pass('quarantine state remains intact on denied access',audit.ok&&audit.data?.[0]?.state==='quarantined');
 console.log('B10 PRIVATE RESCUE EVIDENCE QA '+n+' PASSED; no downloads or hosted operations');
})().catch(e=>{console.error('FAIL B10 EVIDENCE '+String(e.stack||e).replace(/[A-Za-z0-9_-]{64,}/g,'[REDACTED]'));process.exitCode=1});
