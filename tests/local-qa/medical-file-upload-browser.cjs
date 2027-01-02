/* Feature 13: authenticated owner medical upload with actual local Supabase Auth and Storage.
 * Reject malformed files BEFORE Storage; synthetic data and genuine Chromium only.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase keys required');
let n=0;function pass(label,ok){assert.ok(ok,label);console.log('PASS medical upload browser '+label);n++}
async function api(path,method='GET',body,token=anon){
 const response=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',
  Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await response.text();let data=null;try{data=JSON.parse(raw)}catch{}
 return{ok:response.ok,data,status:response.status};
}
async function user(label){
 const email='vfh-medical-upload-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const made=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(made.ok);
 const session=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(session.ok&&session.data?.access_token);
 return {id:made.data.id,email,password,token:session.data.access_token,session:session.data};
}
async function pageFor(browser,who){
 const ctx=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
 await grantLoopbackAccess(ctx,app);
 await ctx.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await ctx.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==app||!(u.pathname.endsWith('.html')||u.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch();
  const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  await route.fulfill({response,body,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await ctx.newPage();
 await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,email,password,id})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const client=createClient(base,anon);
  const login=await client.auth.signInWithPassword({email,password});
  if(login.error||!login.data.session)throw Error('Genuine local browser sign-in failed: '+(login.error?.code||login.error?.name||'no-session'));
  const identity=await client.auth.getUser();
  if(identity.error||identity.data.user?.id!==id)throw Error('Local browser identity verification failed');
 },{base,anon,email:who.email,password:who.password,id:who.id});
 await page.goto(app+'/account.html',{waitUntil:'domcontentloaded'});
 await page.locator('#medicalRecords').waitFor({state:'visible',timeout:30000});
 return {ctx,page};
}
async function main(){
 const [owner,foreign]=await Promise.all([user('owner'),user('foreign')]);
 const a=await api('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic medical upload dog',species:'Dog'},owner.token);
 assert.ok(a.ok&&a.data.length===1);
 const animal=a.data[0].id;
 const browser=await chromium.launch();
 try{
  const current=await pageFor(browser,owner);
  try{
   const page=current.page;
   await page.locator('#medicalAnimal').selectOption(animal);
   await page.locator('#medicalTitle').fill('Synthetic medical test document');
   const pdf=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n');
   let storagePosts=0;
   page.on('request',request=>{if(request.url().includes('/storage/v1/object/vfh-medical-private/')&&request.method()==='POST')storagePosts++});
   await page.locator('#medicalFile').setInputFiles({name:'spoofed.pdf',mimeType:'application/pdf',buffer:Buffer.from('not actually a PDF')});
   await page.locator('#medicalUploadButton').click();
   await page.locator('#medicalStatus').getByText(/PDF file content or ending does not match/).waitFor({timeout:30000});
   pass('disguised PDF blocked before any private Storage request',storagePosts===0);
   await page.locator('#medicalFile').setInputFiles({name:'disguised.png',mimeType:'image/png',buffer:pdf});
   await page.locator('#medicalUploadButton').click();
   await page.locator('#medicalStatus').getByText(/PNG file structure does not match/).waitFor({timeout:30000});
   pass('PDF masquerading as PNG refused without Storage writes',storagePosts===0);
   await page.locator('#medicalFile').setInputFiles({name:'synthetic-report.pdf',mimeType:'application/pdf',buffer:pdf});
   await page.locator('#medicalUploadButton').click();
   await page.locator('#medicalStatus').getByText('Document uploaded into private quarantine. Downloads and sharing remain disabled until genuine scanner clearance.').waitFor({timeout:30000});
   pass('valid synthetic PDF uploaded through genuine authenticated browser',storagePosts===1);
   const saved=await api('/rest/v1/animal_medical_documents?select=id,storage_path&animal_id=eq.'+animal,'GET',undefined,owner.token);
   pass('genuine private metadata persisted for correct owner animal',saved.ok&&saved.data?.length===1&&saved.data[0].storage_path.startsWith(owner.id+'/'+animal+'/'));
   const other=await api('/rest/v1/animal_medical_documents?select=id&animal_id=eq.'+animal,'GET',undefined,foreign.token);
   pass('other authenticated account cannot see private medical metadata',other.ok&&other.data.length===0);
   const file=await fetch(base+'/storage/v1/object/authenticated/vfh-medical-private/'+saved.data[0].storage_path,{
    headers:{apikey:anon,Authorization:'Bearer '+foreign.token}
   });
   pass('other account cannot download stored synthetic PDF bytes',!file.ok);
   pass('file safety warning does not claim malware scanning',(await page.locator('#medicalRecords').innerText()).includes('do not scan for malware'));
   pass('upload interface remains within mobile viewport',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   // Real local Auth + browser download authorization. A trusted scanner is NOT
   // installed: this clearance is a synthetic service-role QA fixture only.
   const pendingPermit=await api('/rest/v1/rpc/authorize_owner_medical_download','POST',
    {p_document_id:saved.data[0].id},owner.token);
   pass('pending medical document cannot obtain download authorization',!pendingPermit.ok);
   const foreignPermit=await api('/rest/v1/rpc/authorize_owner_medical_download','POST',
    {p_document_id:saved.data[0].id},foreign.token);
   pass('other authenticated account cannot authorize document download',!foreignPermit.ok);
   const auditEmpty=await api('/rest/v1/medical_document_download_authorizations?select=id','GET',undefined,owner.token);
   pass('unauthorized or quarantined attempts create no success audit',auditEmpty.ok&&auditEmpty.data.length===0);
   const qaClearAt=new Date().toISOString();
   const syntheticClear=await api('/rest/v1/animal_medical_documents?id=eq.'+saved.data[0].id,
    'PATCH',{screening_status:'cleared',scanner_evidence_id:'SYNTHETIC_QA_ONLY_NOT_A_SCAN',
     screened_at:qaClearAt,cleared_at:qaClearAt},service);
   assert.ok(syntheticClear.ok,'disposable QA service role clearance fixture required');
   await page.locator('#medicalRefresh').click();
   await page.getByRole('button',{name:'Download privately'}).waitFor({state:'visible',timeout:30000});
   await page.waitForFunction(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent==='Download privately');return b&&!b.disabled;});
   // The product intentionally asks the owner to confirm a private download.
   // Playwright otherwise dismisses a JavaScript confirm by default.
   page.once('dialog',dialog=>dialog.accept());
   const downloadPromise=page.waitForEvent('download',{timeout:15000}).catch(async error=>{
    const status=await page.locator('#medicalStatus').innerText();
    throw Error('Medical owner download failed after consent: '+status+' ('+error.message+')');
   });
   await page.getByRole('button',{name:'Download privately'}).click();
   const privateDownload=await downloadPromise;
   pass('cleared synthetic document downloads privately after owner authorization',privateDownload.suggestedFilename().includes('Synthetic medical test document'));
   const ownerAudit=await api('/rest/v1/medical_document_download_authorizations?select=document_id,owner_user_id,action','GET',undefined,owner.token);
   pass('owner download request persisted as database audit event',
    ownerAudit.ok&&ownerAudit.data.length===1&&ownerAudit.data[0].document_id===saved.data[0].id
    &&ownerAudit.data[0].owner_user_id===owner.id&&ownerAudit.data[0].action==='owner_download_authorized');
   const foreignAudit=await api('/rest/v1/medical_document_download_authorizations?select=id','GET',undefined,foreign.token);
   pass('other owner cannot enumerate private download audit',foreignAudit.ok&&foreignAudit.data.length===0);

   // Hold the genuine Storage delete response, leave the page, and verify
   // that stale UI code never sends the subsequent metadata DELETE.
   let metadataDeletes=0,releaseRemoval,removalSeen;
   const removalPending=new Promise(resolve=>{removalSeen=resolve});
   const holdRemoval=new Promise(resolve=>{releaseRemoval=resolve});
   page.on('request',request=>{
    if(request.method()==='DELETE'&&request.url().includes('/rest/v1/animal_medical_documents'))metadataDeletes++;
   });
   await page.route(/\/storage\/v1\/object\/vfh-medical-private(?:\/|\?|$)/,async route=>{
    if(route.request().method()!=='DELETE')return route.continue();
    removalSeen();await holdRemoval;await route.continue();
   });
   page.once('dialog',dialog=>dialog.accept());
   await page.getByRole('button',{name:'Delete document'}).click();
   await Promise.race([removalPending,new Promise((_,reject)=>setTimeout(()=>reject(Error('Medical file removal did not start')),15000))]);
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
   releaseRemoval();
   await page.waitForTimeout(600);
   pass('stale session cannot start metadata deletion after private file removal',metadataDeletes===0);
   const stillMetadata=await api('/rest/v1/animal_medical_documents?select=id&id=eq.'+saved.data[0].id,'GET',undefined,owner.token);
   pass('abandoned delete retains private metadata for safe reconciliation',stillMetadata.ok&&stillMetadata.data.length===1);
   await page.unroute(/\/storage\/v1\/object\/vfh-medical-private(?:\/|\?|$)/);
   await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
   await page.locator('#medicalRecords').waitFor({state:'visible',timeout:30000});

   // Delay file inspection, then leave the page before upload can begin.
   await page.locator('#medicalTitle').fill('Abandoned synthetic upload');
   await page.locator('#medicalFile').setInputFiles({name:'abandoned.pdf',mimeType:'application/pdf',buffer:pdf});
   await page.evaluate(()=>{const original=Blob.prototype.arrayBuffer;let release;const gate=new Promise(resolve=>{release=resolve});window.__releaseFileRead=null;Blob.prototype.arrayBuffer=function(){window.__releaseFileRead=()=>{Blob.prototype.arrayBuffer=original;release()};return gate.then(()=>original.call(this));};});
   await page.locator('#medicalUploadButton').click();
   await page.waitForFunction(()=>!!window.__releaseFileRead);
   await page.evaluate(()=>{window.dispatchEvent(new Event('pagehide'));window.__releaseFileRead();});
   await page.waitForTimeout(350);
   pass('abandoned file inspection cannot start a new Storage upload',storagePosts===1);
   await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
   await page.locator('#medicalRecords').waitFor({state:'visible',timeout:30000});
   // Hold a genuine PostgREST private read, simulate leaving this authenticated
   // page, then release the response. No private data may be re-rendered.
   let releaseMedical,medicalSeen;
   const medicalPending=new Promise(resolve=>{medicalSeen=resolve});
   const holdMedical=new Promise(resolve=>{releaseMedical=resolve});
   await page.route(/\/rest\/v1\/animal_medical_documents\?/,async route=>{
    medicalSeen();await holdMedical;await route.continue();
   });
   await page.locator('#medicalRefresh').click();
   await Promise.race([medicalPending,new Promise((_,reject)=>setTimeout(()=>reject(Error('Medical request did not start')),15000))]);
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
   pass('page exit clears all previously displayed private medical records',
    await page.locator('#medicalRecords').isHidden()&&(await page.locator('#medicalList').innerText())==='');
   const lateMedical=page.waitForResponse(r=>r.url().includes('/rest/v1/animal_medical_documents?'),{timeout:15000});
   releaseMedical();await lateMedical;
   await page.waitForTimeout(350);
   pass('delayed private medical response cannot repaint after page exit',
    await page.locator('#medicalRecords').isHidden()&&(await page.locator('#medicalList').innerText())==='');
  }finally{await current.ctx.close();}
 }finally{await browser.close()}
 console.log('FEATURE13 MEDICAL UPLOAD AUTHENTICATED BROWSER TOTAL '+n+' PASSED; genuine local Auth and Storage');
}
main().catch(e=>{console.error('FAIL medical upload browser '+String(e.stack||e).replace(/[a-f0-9]{48}/g,'[REDACTED]'));process.exitCode=1});
