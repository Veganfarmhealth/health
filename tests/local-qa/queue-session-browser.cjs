const grantLoopbackAccess=require('./grant-loopback-access.cjs');
/* Feature 16: genuine Supabase sessions, professional clinic switching, revoked-role and browser isolation.
 * Local-only synthetic users/clinics; no mock responses or production database calls.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {chromium,webkit}=require('playwright'),AxeBuilder=require('@axe-core/playwright').default;
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);let count=0;
function pass(label,result){assert.ok(result,label);count++;console.log('PASS queue session browser '+label)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status};
}
const rpc=(name,args,token)=>api('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){
 const email='qa-queue-session-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok);
 const t=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(t.ok);
 return{id:u.data.id,session:t.data,token:t.data.access_token};
}
const clinic=name=>({name,doctor_details:'Synthetic QA',address:'QA road Mumbai',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.076,longitude:72.878,consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'Synthetic',registration_number:'QA-NONREAL',registration_authority:'QA',identity_checked_at:new Date().toISOString(),registration_checked_at:new Date().toISOString(),qualifications_checked_at:new Date().toISOString(),clinic_checked_at:new Date().toISOString(),verification_status:'approved',active:true,published:true});
async function pageFor(browser,who,filename,viewport){
 const context=await browser.newContext({viewport,reducedMotion:'reduce'});
 await grantLoopbackAccess(const context=await browser.newContext({viewport,reducedMotion:'reduce'});,'http://127.0.0.1:4173');
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==app||!(url.pathname.endsWith('.html')||url.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch();
  const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:url.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();
 await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,session})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
  const client=createClient(base,anon);
  const r=await client.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
  if(r.error||!r.data.session)throw Error('Genuine local SDK session was not persisted');
 },{base,anon,session:who.session});
 await page.goto(app+'/'+filename,{waitUntil:'domcontentloaded'});
 return{context,page};
}
(async()=>{
 const [staff,customer,outsider]=await Promise.all(['staff','customer','outsider'].map(user));
 const clinics=await api('/rest/v1/clinics?select=*','POST',[clinic('QA Queue A Session'),clinic('QA Queue B Session')],service);
 assert.ok(clinics.ok&&clinics.data.length===2);const[a,b]=clinics.data;
 assert.ok((await api('/rest/v1/vetnow_staff','POST',[
  {clinic_id:a.id,user_id:staff.id,professional_role:'receptionist'},
  {clinic_id:b.id,user_id:staff.id,professional_role:'receptionist'}],service)).ok);
 async function walkin(id,label){
  const r=await rpc('register_reception_walkin',{p_clinic_id:id,p_kind:'street_rescuer',p_species:'Dog',p_animal_label:label,p_note:'',p_client_nonce:randomUUID()},staff.token);
  assert.ok(r.ok,JSON.stringify(r));const q=await rpc('register_clinic_queue',{p_clinic_id:id,p_walkin_id:r.data,p_appointment_id:null},staff.token);
  assert.ok(q.ok,JSON.stringify(q));return q.data;
 }
 const firstWalkin=await walkin(a.id,'Synthetic A 1');await walkin(a.id,'Synthetic A 2');const bWalkin=await walkin(b.id,'Synthetic B 1');
 assert.ok(/^vfh-queue:v1:[0-9a-f]{48}$/.test(firstWalkin.receipt),'genuine private receipt fixture');
 const browser=await (process.env.QA_BROWSER==='webkit'?webkit:chromium).launch();
 try{
  // Public kiosk is anonymous and uses a different browser context without Auth.
  const kioskContext=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 await grantLoopbackAccess(const kioskContext=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});,'http://127.0.0.1:4173');
  await kioskContext.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
  await kioskContext.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==app||!(u.pathname.endsWith('.html')||u.pathname.endsWith('.js')))return route.continue();
   const response=await route.fetch();
   const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base)
    .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
   return route.fulfill({response,body,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
  });
  const kiosk=await kioskContext.newPage();
  await kiosk.goto(app+'/queue-board.html?clinic='+a.id,{waitUntil:'domcontentloaded'});
  await kiosk.getByText('has not enabled a public token board',{exact:false}).waitFor({timeout:30000});
  pass('unauthenticated mobile kiosk initially hides all queue tokens',await kiosk.locator('#serving').isHidden());
  const pro=await pageFor(browser,staff,'professional-queue.html',{width:390,height:844});
  try{
   const page=pro.page;await page.locator('#panel').waitFor({state:'visible',timeout:30000});
   pass('staff gets two genuine assigned clinic choices',await page.locator('#clinic option').count()===2);
   await page.locator('#clinic').selectOption(a.id);
   await page.waitForFunction(()=>document.querySelectorAll('#items article').length===2);
   pass('clinic A loads only its two queue entries',await page.locator('#items article').count()===2);
   await page.locator('#boardToggle:not([disabled])').waitFor({timeout:30000});
   page.once('dialog',dialog=>dialog.accept());
   await page.locator('#boardToggle').click();
   await page.getByText('Public board enabled',{exact:false}).waitFor({timeout:30000});
   await kiosk.locator('#refresh').click();
   await kiosk.getByText('No token has been called',{exact:false}).waitFor({timeout:30000});
   pass('anonymous mobile board shows no fabricated queue token before call',await kiosk.locator('#serving').isHidden());

   await page.locator('#callNext').click();
   await page.getByText('Called token 1.',{exact:false}).waitFor({timeout:30000});
   const afterFirst=await api('/rest/v1/clinic_queue_entries?select=token_number,status&clinic_id=eq.'+a.id,'GET',undefined,staff.token);
   pass('call-next transitions earliest same-clinic waiting token through genuine queue RPC',
    afterFirst.ok&&afterFirst.data.some(x=>x.token_number===1&&x.status==='called')&&afterFirst.data.some(x=>x.token_number===2&&x.status==='waiting'));
   await kiosk.locator('#refresh').click();
   await kiosk.getByText('Latest published queue stage',{exact:false}).waitFor({timeout:30000});
   pass('anonymous kiosk shows only real called token number',
    await kiosk.locator('#number').innerText()==='1'&&await kiosk.locator('#serving').isVisible());
   const kioskMarkup=await kiosk.locator('main').innerText();
   pass('anonymous board does not display animal identifiers, visit data or receipts',
    !kioskMarkup.includes('Synthetic A 1')&&!kioskMarkup.includes(firstWalkin.receipt)&&
    !kioskMarkup.includes(staff.id)&&!kioskMarkup.includes(customer.id));
   pass('anonymous board fits 390px mobile display',await kiosk.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   const boardAxe=await new AxeBuilder({page:kiosk}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   pass('anonymous board has no serious or critical WCAG violations',!boardAxe.violations.some(v=>v.impact==='serious'||v.impact==='critical'));
   page.once('dialog',dialog=>dialog.accept());
   await page.locator('#boardToggle').click();
   await page.getByText('Public board disabled',{exact:false}).waitFor({timeout:30000});
   await kiosk.locator('#refresh').click();
   await kiosk.getByText('has not enabled a public token board',{exact:false}).waitFor({timeout:30000});
   pass('disabling public board hides previously published token',await kiosk.locator('#serving').isHidden());
   await page.locator('#callNext').click();
   await page.getByText('Called token 2.',{exact:false}).waitFor({timeout:30000});
   const afterSecond=await api('/rest/v1/clinic_queue_entries?select=token_number,status&clinic_id=eq.'+a.id,'GET',undefined,staff.token);
   pass('call-next advances to remaining waiting token without recalling already-called token',
    afterSecond.ok&&afterSecond.data.length===2&&afterSecond.data.every(x=>x.status==='called'));
   await page.locator('#callNext').click();
   await page.getByText('No waiting tokens for this clinic today.',{exact:false}).waitFor({timeout:30000});
   // The empty result triggers an asynchronous secure refresh. Verify the
   // settled view, not the transient cleared list during that refresh.
   await page.waitForFunction(()=>document.querySelectorAll('#items article').length===2,{timeout:30000});
   const stillTwo=await api('/rest/v1/clinic_queue_entries?select=id,token_number&clinic_id=eq.'+a.id,'GET',undefined,staff.token);
   pass('empty call-next does not create synthetic queue entries',stillTwo.ok&&stillTwo.data.length===2&&await page.locator('#items article').count()===2);
   await page.locator('#clinic').selectOption(b.id);
   await page.waitForFunction(()=>document.querySelectorAll('#items article').length===1);
   pass('switching clinics clears former clinic queue data',await page.locator('#items article').count()===1);
   await page.locator('#clinic').selectOption(a.id);
   await page.locator('#clinic').selectOption(b.id);
   await page.waitForFunction(()=>document.querySelectorAll('#items article').length===1);
   pass('rapid clinic switch rejects stale previous clinic rendering',await page.locator('#clinic').inputValue()===b.id&&await page.locator('#items article').count()===1);
   // Rapid resume events can trigger overlapping removeChannel() promises.
   // Only the latest subscription generation may remain active.
   await page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
   });
   await page.waitForFunction(()=>document.querySelectorAll('#items article').length===1);
   pass('rapid foreground reconnect maintains only the selected clinic records',
    await page.locator('#clinic').inputValue()===b.id&&await page.locator('#items article').count()===1);
   pass('staff mobile page fits 390px',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   pass('staff screen has no serious/critical axe violations',!axe.violations.some(v=>v.impact==='serious'||v.impact==='critical'));
   // Genuine browser network outage and recovery: no cached cross-clinic queue may survive.
   await pro.context.setOffline(true);
   await page.locator('#refresh').click();
   await page.getByText('Unable to verify clinic login while offline.',{exact:false}).waitFor({timeout:30000});
   pass('staff network failure clears queue records without falsely ending sign-in',await page.locator('#items article').count()===0&&await page.locator('#panel').isVisible());
   await pro.context.setOffline(false);
   await page.locator('#refresh').click();
   await page.waitForFunction(()=>document.querySelectorAll('#items article').length===1);
   pass('staff reconnect recovers only currently selected clinic',await page.locator('#items article').count()===1&&await page.locator('#clinic').inputValue()===b.id);
   // Two independent authenticated browser contexts must agree on one
   // authorized clinic queue; revocation is enforced across both clients.
   const peer=await pageFor(browser,staff,'professional-queue.html',{width:1280,height:800});
   try{
    await peer.page.locator('#panel').waitFor({state:'visible',timeout:30000});
    await peer.page.locator('#clinic').selectOption(b.id);
    await peer.page.waitForFunction(()=>document.querySelectorAll('#items article').length===1);
    pass('two concurrent signed-in staff browser contexts are clinic isolated',await peer.page.locator('#items article').count()===1);
    const transition=await rpc('transition_clinic_queue',{p_queue_id:bWalkin.queue_id,p_next_status:'called',p_version:0},staff.token);
    assert.ok(transition.ok&&transition.data===1,'authorized shared queue transition');
    await page.locator('#refresh').click();
    await peer.page.locator('#refresh').click();
    await page.getByText('Token 1 · called',{exact:false}).waitFor({timeout:30000});
    await peer.page.getByText('Token 1 · called',{exact:false}).waitFor({timeout:30000});
    pass('concurrent clients observe same server-audited queue stage',(await page.locator('#items article').count())===1&&(await peer.page.locator('#items article').count())===1);
    const revoked=await api('/rest/v1/vetnow_staff?clinic_id=eq.'+b.id+'&user_id=eq.'+staff.id,'DELETE',undefined,service);
    assert.ok(revoked.ok);
    await page.locator('#refresh').click();
    await page.getByText('Clinic queue permission revoked.',{exact:false}).waitFor({timeout:30000});
    pass('revoked clinic access empties queue records immediately',await page.locator('#items article').count()===0);
    pass('revoked clinic access clears stale receipt/input',await page.locator('#issued').innerText()===''&&(await page.locator('#reference').inputValue())==='');
    await peer.page.locator('#refresh').click();
    await peer.page.getByText('Clinic queue permission revoked.',{exact:false}).waitFor({timeout:30000});
    pass('revoked clinic assignment blocks other concurrent browser too',await peer.page.locator('#items article').count()===0);
   }finally{await peer.context.close()}
   // Restore permission, then revoke a different clinic while its queue is visible.
   // This guards against stale Realtime/polling callbacks after permission changes.
   const reinstated=await api('/rest/v1/vetnow_staff','POST',
    {clinic_id:b.id,user_id:staff.id,professional_role:'receptionist'},service);
   assert.ok(reinstated.ok);
   await page.locator('#clinic').selectOption(a.id);
   await page.waitForFunction(()=>document.querySelectorAll('#items article').length===2);
   const again=await page.locator('#clinic').selectOption(b.id);
   await page.waitForFunction(()=>document.querySelectorAll('#items article').length===1);
   pass('reinstated staff assignment can select clinic B',await page.locator('#items article').count()===1);
   const revokedAgain=await api('/rest/v1/vetnow_staff?clinic_id=eq.'+b.id+'&user_id=eq.'+staff.id,
    'DELETE',undefined,service);
   assert.ok(revokedAgain.ok);
   await page.locator('#refresh').click();
   await page.getByText('Clinic queue permission revoked.',{exact:false}).waitFor({timeout:30000});
   pass('repeat revocation blocks access without leaked clinic entries',await page.locator('#items article').count()===0);
   await page.locator('#clinic').selectOption(a.id);
   await page.waitForFunction(()=>document.querySelectorAll('#items article').length===2);
   pass('remaining authorized clinic continues after other clinic revocation',await page.locator('#items article').count()===2);
  }finally{await pro.context.close();await kioskContext.close()}
  const own=await pageFor(browser,customer,'queue-status.html',{width:390,height:844});
  try{
   const page=own.page;await page.locator('#panel').waitFor({state:'visible',timeout:30000});
   await page.getByText('No checked-in appointments in a clinic queue yet.',{exact:false}).waitFor({timeout:30000});
   pass('signed-in customer cannot see other users walk-in queue tokens',await page.locator('#items .row').count()===0);
   pass('customer queue status mobile page fits 390px',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   await page.locator('#receiptStatus').evaluate(node=>node.textContent='STALE PRIVATE RECEIPT STATUS');
   await page.locator('#refresh').click();
   await page.getByText('No checked-in appointments in a clinic queue yet.',{exact:false}).waitFor({timeout:30000});
   pass('customer refresh clears previously displayed private receipt status',(await page.locator('#receiptStatus').innerText())==='');
   // Hold a genuine successful backend lookup until AFTER a subsequent authorized
   // refresh. The late reply must never restore an outdated private receipt status.
   let releaseLookup,lookupStarted;
   const lookupGate=new Promise(resolve=>{releaseLookup=resolve});
   const started=new Promise(resolve=>{lookupStarted=resolve});
   await page.route('**/rest/v1/rpc/lookup_clinic_queue_receipt',async route=>{
    const response=await route.fetch();
    lookupStarted();
    await lookupGate;
    await route.fulfill({response});
   });
   await page.locator('#receipt').fill(firstWalkin.receipt);
   await page.locator('#lookup').click();
   await started;
   await page.locator('#refresh').click();
   await page.getByText('Private queue status refreshed.',{exact:false}).waitFor({timeout:30000});
   releaseLookup();
   await page.waitForFunction(()=>document.querySelector('#lookup').disabled===false,{timeout:30000});
   pass('delayed genuine receipt response cannot reappear after newer refresh',(await page.locator('#receiptStatus').innerText())==='');
   await page.unroute('**/rest/v1/rpc/lookup_clinic_queue_receipt');
   await own.context.setOffline(true);
   await page.locator('#refresh').click();
   await page.getByText('Unable to verify login while offline.',{exact:false}).waitFor({timeout:30000});
   pass('customer temporary outage clears private results without signout',await page.locator('#items .row').count()===0&&await page.locator('#panel').isVisible());
   await own.context.setOffline(false);
   await page.locator('#refresh').click();
   await page.getByText('No checked-in appointments in a clinic queue yet.',{exact:false}).waitFor({timeout:30000});
   pass('customer queue recovers safely after reconnect',await page.locator('#panel').isVisible()&&await page.locator('#items .row').count()===0);
   await page.evaluate(async({base,anon})=>{
    const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
    const db=createClient(base,anon);const r=await db.auth.signOut();if(r.error)throw r.error;
   },{base,anon});
   await page.getByText('Signed out.',{exact:false}).waitFor({timeout:30000});
   pass('real SDK sign-out hides customer queue and clears status panel',await page.locator('#panel').isHidden()&&await page.locator('#items').innerText()==='');
  }finally{await own.context.close()}
  const denied=await pageFor(browser,outsider,'professional-queue.html',{width:390,height:844});
  try{
   await denied.page.getByText('No clinic queue access assigned.',{exact:false}).waitFor({timeout:30000});
   pass('unassigned user denied professional queue',await denied.page.locator('#panel').isHidden());
  }finally{await denied.context.close()}
 }finally{await browser.close()}
 console.log('FEATURE16 QUEUE SESSION AUTHENTICATED BROWSER TOTAL '+count+' PASSED; disposable GoTrue, clinic roles, Chromium');
})().catch(error=>{console.error('FAIL queue session browser '+String(error.stack||error));process.exitCode=1});
