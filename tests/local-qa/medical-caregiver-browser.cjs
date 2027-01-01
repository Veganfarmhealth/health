const grantLoopbackAccess=require('./grant-loopback-access.cjs');
/* Phase 12 Feature 13: genuine owner/caregiver browser with disposable Supabase Auth and Storage.
 * Uses synthetic PDF bytes only. Checks mobile, desktop and WCAG axe.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {chromium}=require('playwright'),AxeBuilder=require('@axe-core/playwright').default;
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);let count=0;
function pass(name,condition){assert.ok(condition,name);count++;console.log('PASS caregiver browser '+name)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{signal:AbortSignal.timeout(15000),method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}return{ok:r.ok,data};
}
// Hold genuine Storage bytes, never a mocked response. Bound every phase and
// release the gate even if the click, authorization mutation or assertion fails.
async function delayedStorage(page,label,mutate){
 const pattern=/^http:\/\/127\.0\.0\.1:54321\/storage\/v1\/object\/(?:authenticated\/)?vfh-medical-private\//;
 let release,ready,fail,handlerDone,seen=false;
 const gate=new Promise(resolve=>{release=resolve});
 const started=new Promise((resolve,reject)=>{ready=resolve;fail=reject});
 started.catch(()=>{});
 const done=new Promise(resolve=>{handlerDone=resolve});
 async function bounded(promise,phase,ms=20000){
  let timer;
  try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+': '+phase+' timed out after '+ms+'ms')),ms)})])}
  finally{clearTimeout(timer)}
 }
 const handler=async route=>{
  seen=true;
  try{
   const response=await route.fetch({timeout:15000});
   assert.ok(response.ok(),label+': genuine Storage response must succeed before consent changes');
   ready();
   await bounded(gate,'held Storage gate',60000);
   await route.fulfill({response});
  }catch(error){fail(error);try{await route.abort()}catch{};throw error}
  finally{handlerDone()}
 };
 await page.route(pattern,handler,{times:1});
 const click=page.getByRole('button',{name:'Download authorized attachment'}).click({timeout:20000});
 click.catch(fail);
 try{
  await bounded(started,'waiting for successful Storage response');
  console.log('CAREGIVER RACE '+label+': genuine Storage response held');
  await bounded(Promise.resolve().then(mutate),'authorization change',30000);
 }finally{
  release();
  try{await bounded(Promise.allSettled([click,...(seen?[done]:[])]),'click and route cleanup',25000)}
  finally{await page.unroute(pattern,handler)}
 }
 await click;
 console.log('CAREGIVER RACE '+label+': response released');
}
async function user(label){
 const email='caregiver-ui-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const t=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(t.ok);
 return{id:a.data.id,session:t.data,token:t.data.access_token};
}
async function pageFor(browser,who,viewport){
 const context=await browser.newContext({viewport,reducedMotion:'reduce',acceptDownloads:true});
 await grantLoopbackAccess(const context=await browser.newContext({viewport,reducedMotion:'reduce',acceptDownloads:true});,'http://127.0.0.1:4173');
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==app||!(u.pathname.endsWith('.html')||u.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch();
  const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();
 const authNetwork={failed:[],requests:[],responses:[],console:[]};
 page.on('request',request=>{const u=new URL(request.url());if(u.origin===base&&u.pathname.startsWith('/auth/v1/')){const h=request.headers();authNetwork.requests.push({method:request.method(),path:u.pathname,origin:h.origin||null,requestedHeaders:h['access-control-request-headers']||null});}});
 page.on('requestfailed',request=>{const u=new URL(request.url());if(u.origin===base)authNetwork.failed.push({method:request.method(),path:u.pathname,error:request.failure()?.errorText||'unknown'});});
 page.on('response',response=>{const u=new URL(response.url());if(u.origin===base&&u.pathname.startsWith('/auth/v1/')){const h=response.headers();authNetwork.responses.push({status:response.status(),path:u.pathname,allowOrigin:h['access-control-allow-origin']||null,allowHeaders:h['access-control-allow-headers']||null});}});
 page.on('console',message=>{const s=message.text();if(/CORS|Failed to fetch|Access to fetch|ERR_FAILED/i.test(s))authNetwork.console.push(s.slice(0,400));});
 await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
 const auth=await page.evaluate(async({base,anon,session})=>{
  try{
   const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
   const c=createClient(base,anon);
   const result=await c.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
   return{ok:!result.error&&!!result.data.session,error:result.error?{name:result.error.name,message:result.error.message,status:result.error.status||null}:null};
  }catch(error){return{ok:false,error:{name:error?.name||'Error',message:String(error?.message||error).slice(0,240)}};}
 },{base,anon,session:who.session});
 if(!auth.ok){console.error('CAREGIVER AUTH SESSION DIAGNOSTIC '+JSON.stringify({auth,network:authNetwork}));throw Error('Genuine local session setup failed');}
 await page.goto(app+'/caregiver-medical.html',{waitUntil:'domcontentloaded'});
 return {context,page};
}

// Local disposable-DB synthetic fixture only; no malware scanner was run.
function localFixtureClear(id){
 if(!/^[0-9a-f-]{36}$/.test(id))throw Error('Invalid fixture UUID');
 const {execFileSync}=require('node:child_process');
 execFileSync('psql',['-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-c',"update public.animal_medical_documents set screening_status='cleared',scanner_evidence_id='LOCAL_SYNTHETIC_TEST_ONLY_NOT_SCANNED',screened_at=now(),cleared_at=now() where id='"+id+"'::uuid"],{env:{...process.env,PGPASSWORD:'postgres'},stdio:'ignore'});
}

(async()=>{
 const [owner,caregiver,other]=await Promise.all(['owner','caregiver','outsider'].map(user));
 const animal=await api('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic rescued dog',species:'Dog'},owner.token);
 assert.ok(animal.ok&&animal.data.length===1);
 const animalId=animal.data[0].id,path=owner.id+'/'+animalId+'/'+randomUUID()+'.pdf';
 const bytes=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n');
 const upload=await fetch(base+'/storage/v1/object/vfh-medical-private/'+path,{method:'POST',headers:{apikey:anon,Authorization:'Bearer '+owner.token,'Content-Type':'application/pdf'},body:bytes});
 assert.ok(upload.ok,'Synthetic file uploaded');
 const d=await api('/rest/v1/animal_medical_documents?select=*','POST',{user_id:owner.id,animal_id:animalId,storage_path:path,document_kind:'report',display_name:'Synthetic caregiver test report',content_type:'application/pdf',file_size_bytes:bytes.length},owner.token);
 assert.ok(d.ok&&d.data.length===1);
 const pending=await fetch(base+'/storage/v1/object/authenticated/vfh-medical-private/'+path,{headers:{apikey:anon,Authorization:'Bearer '+owner.token}});
 pass('unscanned document blocks owner direct download',!pending.ok);
 localFixtureClear(d.data[0].id);
 const browser=await chromium.launch();
 try{
  const own=await pageFor(browser,owner,{width:390,height:844});
  let invite;
  try{
   const page=own.page;
   await page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   await page.waitForFunction(()=>document.querySelector('#ownerDocument')?.options.length>1);
   pass('genuine signed-in owner sees private document',await page.locator('#ownerDocument').locator('option').count()===2);
   await page.locator('#ownerDocument').selectOption(d.data[0].id);
   await page.locator('#duration').selectOption('12');
   await page.locator('#issueConsent').check();
   await page.locator('#issueButton').click();
   await page.locator('#invitationPanel').waitFor({state:'visible',timeout:30000});
   invite=await page.locator('#inviteOutput').inputValue();
   pass('owner browser creates a one-use invitation',/^[0-9a-f-]{36}$/i.test(invite));
   await page.getByText('Awaiting acceptance',{exact:false}).waitFor({timeout:30000});
   pass('owner sees pending permission, but not a public medical URL',(await page.locator('#ownerGrants').innerText()).includes('Awaiting acceptance')&&!page.url().includes('storage'));
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
   pass('page exit clears private invitation token and owner records',await page.locator('#workspace').isHidden()&&await page.locator('#inviteOutput').inputValue()===''&&await page.locator('#ownerGrants article').count()===0);
   await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
   await page.locator('#workspace').waitFor({state:'visible'});
   pass('owner private UI fits mobile viewport',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   const a11y=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   console.log('CAREGIVER OWNER AXE '+JSON.stringify(a11y.violations.map(v=>({id:v.id,impact:v.impact}))));
   pass('owner screen has no serious or critical axe violations',!a11y.violations.some(v=>['serious','critical'].includes(v.impact)));
  }finally{await own.context.close()}
  const care=await pageFor(browser,caregiver,{width:390,height:844});
  try{
   const page=care.page;
   await page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   await page.waitForFunction(()=>document.querySelector('#ownerDocument')?.options.length===1);
   await page.getByText('No currently authorized caregiver attachments.',{exact:false}).waitFor({timeout:30000});
   pass('caregiver cannot see owner-only document choices',await page.locator('#ownerDocument option').count()===1);
   pass('caregiver has no attachments before accepting',(await page.locator('#caregiverGrants').innerText()).includes('No currently authorized'));
   // Hold the genuine acceptance response after server execution, then leave the workspace.
   let releaseAccept, observedAccept;
   const heldAccept=new Promise(resolve=>{releaseAccept=resolve});
   const reachedAccept=new Promise(resolve=>{observedAccept=resolve});
   const acceptRoute='**/rest/v1/rpc/medical_accept_caregiver_invite';
   await page.route(acceptRoute,async route=>{
    const response=await route.fetch();observedAccept();await heldAccept;await route.fulfill({response});
   });
   await page.locator('#inviteToken').fill(invite);
   await page.locator('#acceptConsent').check();
   await page.locator('#acceptButton').click();
   await reachedAccept;
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
   releaseAccept();
   await page.waitForFunction(()=>!document.querySelector('#acceptButton').disabled);
   pass('abandoned acceptance cannot repopulate private workspace',await page.locator('#workspace').isHidden()&&await page.locator('#caregiverGrants article').count()===0);
   await page.unroute(acceptRoute);
   // Server acceptance is not undone by browser cleanup; revoke and issue fresh consent.
   const accepted=await api('/rest/v1/medical_caregiver_grants?select=id&document_id=eq.'+d.data[0].id+'&revoked_at=is.null','GET',undefined,owner.token);
   assert.ok(accepted.ok&&accepted.data.length===1);
   const revoked=await api('/rest/v1/rpc/medical_revoke_caregiver','POST',{p_grant:accepted.data[0].id},owner.token);
   assert.ok(revoked.ok&&revoked.data===true);
   const fresh=await api('/rest/v1/rpc/medical_invite_caregiver','POST',{p_document:d.data[0].id,p_hours:12,p_confirm:true},owner.token);
   assert.ok(fresh.ok);invite=fresh.data;
   await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
   await page.locator('#workspace').waitFor({state:'visible'});
   await page.locator('#inviteToken').fill(invite);
   await page.locator('#acceptConsent').check();
   await page.locator('#acceptButton').click();
   await page.getByText('Read-only caregiver access accepted for one owner-selected attachment.').waitFor({timeout:30000});
   pass('caregiver accepts invitation in authenticated browser',await page.locator('#caregiverGrants article').count()===1);
   pass('caregiver inbox reveals no full file path or owner email',!(await page.locator('#caregiverGrants').innerText()).includes(path)&&!(await page.locator('#caregiverGrants').innerText()).includes('@'));
   const downloadPromise=page.waitForEvent('download',{timeout:15000});
   await page.getByRole('button',{name:'Download authorized attachment'}).click();
   const downloaded=await downloadPromise;
   pass('caregiver browser downloads explicitly shared private file',!!downloaded.suggestedFilename());
   const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   console.log('CAREGIVER ACCEPTED AXE '+JSON.stringify(axe.violations.map(v=>({id:v.id,impact:v.impact}))));
   pass('accepted caregiver screen has no serious or critical axe violations',!axe.violations.some(v=>['serious','critical'].includes(v.impact)));
   pass('caregiver screen fits 390px mobile viewport',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   // A previously authorized Storage HTTP response is deliberately held until
   // the real owner has revoked consent. Browser must not surface the old bytes.
   let downloadsAfterConsent=0;
   page.on('download',()=>{downloadsAfterConsent++});
   await delayedStorage(page,'revocation',async()=>{
   const ownerGrants=await api('/rest/v1/medical_caregiver_grants?select=id&document_id=eq.'+d.data[0].id+'&revoked_at=is.null','GET',undefined,owner.token);
   assert.ok(ownerGrants.ok&&ownerGrants.data.length===1,'one active synthetic consent');
   const ownerRevocation=await api('/rest/v1/rpc/medical_revoke_caregiver','POST',{p_grant:ownerGrants.data[0].id},owner.token);
   assert.ok(ownerRevocation.ok&&ownerRevocation.data===true,'synthetic owner revocation succeeded');
   });
   await page.getByText('Owner authorization is no longer active.',{exact:false}).waitFor({timeout:30000});
   pass('delayed successful Storage response cannot trigger download after owner revocation',downloadsAfterConsent===0);
   await page.locator('#refreshCaregiver').click();
   await page.getByText('No currently authorized caregiver attachments.',{exact:false}).waitFor({timeout:30000});
   pass('owner revocation removes private caregiver card on active browser',await page.locator('#caregiverGrants article').count()===0);
   const revokedDownload=await fetch(base+'/storage/v1/object/authenticated/vfh-medical-private/'+path,{headers:{apikey:anon,Authorization:'Bearer '+caregiver.token}});
   pass('owner revocation blocks caregiver Storage access on active browser',!revokedDownload.ok);
   const newInvitation=await api('/rest/v1/rpc/medical_invite_caregiver','POST',{p_document:d.data[0].id,p_hours:12,p_confirm:true},owner.token);
   assert.ok(newInvitation.ok,'separate new owner grant fixture');
   await page.locator('#inviteToken').fill(newInvitation.data);
   await page.locator('#acceptConsent').check();
   await page.locator('#acceptButton').click();
   await page.getByText('Read-only caregiver access accepted for one owner-selected attachment.',{exact:false}).waitFor({timeout:30000});
   pass('revoked caregiver needs entirely new explicit invitation to regain access',await page.locator('#caregiverGrants article').count()===1);
   // Expiry is advanced only in disposable local Supabase, during a previously
   // permitted download. A finished response must still be denied at release.
   await delayedStorage(page,'expiry',async()=>{
   const activeGrant=await api('/rest/v1/medical_caregiver_grants?select=id&document_id=eq.'+d.data[0].id+'&revoked_at=is.null','GET',undefined,owner.token);
   assert.ok(activeGrant.ok&&activeGrant.data.length===1,'active synthetic grant for expiry');
   const expired=await api('/rest/v1/medical_caregiver_grants?id=eq.'+activeGrant.data[0].id,'PATCH',{
    created_at:new Date(Date.now()-3*3600000).toISOString(),
    expires_at:new Date(Date.now()-3600000).toISOString()
   },service);
   assert.ok(expired.ok,'disposable service-role consent expiry');
   });
   await page.getByText('Owner authorization is no longer active.',{exact:false}).waitFor({timeout:30000});
   pass('delayed Storage response cannot trigger download after permission expiry',downloadsAfterConsent===0);
   await page.locator('#refreshCaregiver').click();
   await page.getByText('No currently authorized caregiver attachments.',{exact:false}).waitFor({timeout:30000});
   pass('expired caregiver grant disappears from active browser',await page.locator('#caregiverGrants article').count()===0);
   // A new, explicitly consented grant is required before voluntary withdrawal.
   const leaveInvitation=await api('/rest/v1/rpc/medical_invite_caregiver','POST',{p_document:d.data[0].id,p_hours:12,p_confirm:true},owner.token);
   assert.ok(leaveInvitation.ok,'owner issued fresh consent after expiration');
   await page.locator('#inviteToken').fill(leaveInvitation.data);
   await page.locator('#acceptConsent').check();
   await page.locator('#acceptButton').click();
   await page.getByText('Read-only caregiver access accepted for one owner-selected attachment.',{exact:false}).waitFor({timeout:30000});
   page.once('dialog',d=>d.accept());
   await page.getByRole('button',{name:'Stop my access'}).click();
   await page.getByText('You no longer have caregiver access to that attachment.').waitFor({timeout:30000});
   pass('caregiver can revoke their own access in browser',await page.locator('#caregiverGrants article').count()===0);
   const forbidden=await fetch(base+'/storage/v1/object/authenticated/vfh-medical-private/'+path,{headers:{apikey:anon,Authorization:'Bearer '+caregiver.token}});
   pass('after caregiver withdrawal direct Storage file read denied',!forbidden.ok);
   // A genuine auth signout racing with a completed Storage response cannot
   // emit a browser download from the earlier account.
   const finalInvite=await api('/rest/v1/rpc/medical_invite_caregiver','POST',{p_document:d.data[0].id,p_hours:12,p_confirm:true},owner.token);
   assert.ok(finalInvite.ok,'new synthetic invitation for session-change acceptance');
   await page.locator('#inviteToken').fill(finalInvite.data);
   await page.locator('#acceptConsent').check();
   await page.locator('#acceptButton').click();
   await page.getByText('Read-only caregiver access accepted for one owner-selected attachment.',{exact:false}).waitFor({timeout:30000});
   await delayedStorage(page,'sign-out',async()=>{
   await page.evaluate(async({base,anon})=>{
    const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
    const client=createClient(base,anon);
    const result=await client.auth.signOut();if(result.error)throw result.error;
   },{base,anon});
   await page.locator('#workspace').waitFor({state:'hidden',timeout:30000});
   });
   await page.waitForTimeout(350);
   pass('signed-out caregiver cannot surface an in-flight medical download',downloadsAfterConsent===0&&await page.locator('#workspace').isHidden());
  }finally{await care.context.close()}
  const stranger=await pageFor(browser,other,{width:1440,height:900});
  try{
   await stranger.page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   pass('unrelated authenticated user sees zero shared files',await stranger.page.locator('#caregiverGrants article').count()===0);
   pass('desktop caregiver page has no overflow',await stranger.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  }finally{await stranger.context.close()}
 }finally{await browser.close()}
 console.log('FEATURE13 AUTHENTICATED CAREGIVER BROWSER TOTAL '+count+' PASSED; synthetic JWT, PDF and Chromium only');
})().catch(error=>{console.error('FAIL caregiver browser '+String(error.stack||error));process.exitCode=1});
