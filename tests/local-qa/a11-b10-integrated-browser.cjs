const grantLoopbackAccess=require('./grant-loopback-access.cjs');
/* A-11 + B-10 RC authenticated Chromium acceptance against disposable Supabase.
 * Actual UI + actual local Auth/RPC/RLS; synthetic fixtures, never hosted data.
 * No external dispatch, medical diagnosis, private evidence upload or financial activation.
 */
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium,webkit}=require('playwright');
const engine=process.env.QA_BROWSER||'chromium';
assert.ok(['chromium','webkit'].includes(engine),'Unsupported QA browser');
const root='http://127.0.0.1:54321',site='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error('Hosted QA refused');
let passed=0;
function pass(label,ok){assert.ok(ok,label);passed++;console.log('PASS RC browser '+label)}
async function api(path,method='GET',payload,token=anon){
 const r=await fetch(root+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(payload===undefined?{}:{'Content-Type':'application/json'})},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return {ok:r.ok,data,status:r.status};
}
const rpc=(name,body,token)=>api('/rest/v1/rpc/'+name,'POST',body,token);
async function user(label){
 const email='rc-browser-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(a.ok&&a.data?.id,'Create local user '+label);
 const b=await api('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(b.ok&&b.data?.access_token,'Authenticate local user '+label);
 return {id:a.data.id,session:b.data,token:b.data.access_token};
}
async function visit(browser,who,path,width=390){
 // A separate WebKit engine per authenticated page avoids cross-page renderer
 // pressure from Supabase subscriptions. Chromium retains its shared engine.
 const isolatedBrowser=engine==='webkit'?await webkit.launch():null;
 const activeBrowser=isolatedBrowser||browser;
 const ctx=await activeBrowser.newContext({viewport:{width,height:850},reducedMotion:'reduce'});
 await grantLoopbackAccess(const ctx=await activeBrowser.newContext({viewport:{width,height:850},reducedMotion:'reduce'});,'http://127.0.0.1:4173');
 const crashes=[];
 ctx.on('page',p=>p.on('crash',()=>crashes.push('page crash: '+path)));
 activeBrowser.on('disconnected',()=>crashes.push('browser disconnected: '+path));
 await ctx.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',r=>r.abort());
 await ctx.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==site||!(u.pathname.endsWith('.html')||u.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch();
  const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',root)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await ctx.newPage();
 const errors=[],requestFailures=[];
 page.on('pageerror',e=>errors.push(String(e.message)));
 page.on('close',()=>crashes.push('page closed: '+path));
 page.on('requestfailed',r=>requestFailures.push({url:r.url(),error:r.failure()?.errorText||'request failed'}));
 // Bootstrap genuine Auth on an inert same-origin document, not the emergency
 // application (which starts its own Auth clients and background work).
 await ctx.route(site+'/__qa_auth_bootstrap',route=>route.fulfill({
  status:200,contentType:'text/html',body:'<!doctype html><html><head><title>Local QA Auth</title></head><body></body></html>'
 }));
 await page.goto(site+'/__qa_auth_bootstrap',{waitUntil:'domcontentloaded'});
 if(who){
  await page.evaluate(async({root,anon,session})=>{
   const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
   const db=createClient(root,anon);
   const r=await db.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
   if(r.error||!r.data.session)throw Error('Local browser session not persisted');
  },{root,anon,session:who.session});
 }
 errors.length=0; // Only attribute runtime exceptions to the page under test.
 const response=await page.goto(site+'/'+path,{waitUntil:'domcontentloaded'});
 assert.ok(response?.ok(),'Serve '+path);
 return {ctx,page,errors,isolatedBrowser,crashes,requestFailures};
}
async function fits(page,label){
 const context=page.context(),url=page.url();
 for(const width of [320,360,375,390,414,430,768,1440]){
  const probe=await context.newPage();
  try{
   await probe.setViewportSize({width,height:850});
   await probe.goto(url,{waitUntil:'domcontentloaded'});
   pass(label+' mobile/desktop width '+width,
    await probe.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  }catch(error){
   throw Error(engine+' viewport regression '+label+' at '+width+'px: '+String(error.message).slice(0,220));
  }finally{
   if(!probe.isClosed())await probe.close();
  }
 }
}
(async()=>{
 const [owner,other,admin,staff]=await Promise.all(['owner','outsider','admin','clinic'].map(user));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const clinic=await api('/rest/v1/clinics?select=id','POST',{
  name:'RC Synthetic Receiving Clinic',doctor_details:'QA-only facility',address:'Synthetic QA street',
  city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
  latitude:19.076,longitude:72.877,consultation_fee_paise:0,services:['consultation'],
  species:['Dog'],doctor_name:'Synthetic veterinarian',registration_number:'QA-RC-NOT-REAL',
  registration_authority:'Synthetic Council',identity_checked_at:new Date().toISOString(),
  registration_checked_at:new Date().toISOString(),qualifications_checked_at:new Date().toISOString(),
  clinic_checked_at:new Date().toISOString(),verification_status:'approved',active:true,published:true
 },service);
 assert.ok(clinic.ok&&clinic.data?.length===1,JSON.stringify(clinic.data));
 const clinicId=clinic.data[0].id;
 assert.ok((await api('/rest/v1/vetnow_staff','POST',{clinic_id:clinicId,user_id:staff.id,professional_role:'clinic_administrator'},service)).ok);
 const animal=await rpc('register_ownerless_rescue_animal',{p_species:'Dog',p_label:'Synthetic RC patient',p_nonce:randomUUID()},owner.token);
 assert.ok(animal.ok);
 const request=await rpc('vfh_request_rescue_emergency',{
  p_rescue:animal.data,p_urgency:'urgent',
  p_situation:'Synthetic integration Chromium handover verification',
  p_pickup_area:'Synthetic Mumbai area'
 },owner.token);
 assert.ok(request.ok);const id=request.data;
 const provider=await api('/rest/v1/healthcare_network_providers?select=id','POST',{
  category:'animal_ambulance',name:'Synthetic RC provider',description:'QA only no dispatch',
  address:'Synthetic Road',city:'Mumbai',state:'Maharashtra',pin_code:'400001',
  approved:true,published:true,active:true,reviewed_by:admin.id,verified_at:new Date().toISOString()
 },service);
 assert.ok(provider.ok&&provider.data?.length===1);
 const providerId=provider.data[0].id;
 assert.equal((await rpc('vfh_admin_set_rescue_availability',{
  p_provider:providerId,p_state:'available',p_minutes:15,
  p_note:'Disposable test-only provider availability'
 },admin.token)).data,true);
 assert.equal((await rpc('vfh_admin_advance_rescue_emergency',{
  p_emergency:id,p_next_state:'assigned',p_provider:providerId,
  p_evidence:'Synthetic QA independent assignment for receiving clinic'
 },admin.token)).data,true);
 assert.equal((await rpc('vfh_admin_propose_rescue_handover',{
  p_emergency:id,p_clinic:clinicId,
  p_reason:'Synthetic transfer proposal for receiving-clinic Chromium acceptance'
 },admin.token)).data,true);
 const browser=engine==='chromium'?await chromium.launch():null;
 try{
  const trust=await visit(browser,owner,'trust-score.html');
  try{
   await trust.page.locator('#panel').waitFor({state:'visible',timeout:30000});
   pass('owner sees real 60% neutral trust baseline',await trust.page.locator('#score').innerText()==='60%'&&
    (await trust.page.locator('#classification').innerText()).includes('Neutral'));
   pass('emergency score independence visible',(await trust.page.locator('#panel').innerText()).includes('Emergency treatment is never restricted'));
   await fits(trust.page,'Trust Score');
   pass('Trust Score page has no JS errors',trust.errors.length===0);
  }finally{await trust.ctx.close();if(trust.isolatedBrowser)await trust.isolatedBrowser.close()}
  const care=await visit(browser,owner,'account.html');
  try{
   await care.page.locator('#a11Care').getByText('Trust Score: 60%',{exact:false}).waitFor({timeout:30000});
   pass('A11 care page shows authenticated recovery and appeal workspace',
     (await care.page.locator('#a11Care').innerText()).includes('Recovery and follow-up'));
   await fits(care.page,'Customer account and private care');
   pass('customer care account has no JavaScript errors',care.errors.length===0);
  }finally{await care.ctx.close();if(care.isolatedBrowser)await care.isolatedBrowser.close()}
  const account=await visit(browser,owner,'appointment-accountability.html');
  try{
   await account.page.locator('#cases').waitFor({state:'visible',timeout:30000});
   pass('authenticated owner sees private attendance state',await account.page.locator('#cases').innerText().then(x=>x.includes('No attendance reports')));
   await fits(account.page,'Attendance reviews');
   pass('attendance page has no JS errors',account.errors.length===0);
  }finally{await account.ctx.close();if(account.isolatedBrowser)await account.isolatedBrowser.close()}
  const clinicView=await visit(browser,staff,'clinic-rescue-handover.html');
  try{
   await clinicView.page.waitForFunction(()=>document.querySelector('#clinic')?.options.length>0,{timeout:30000});
   const selector=clinicView.page.locator('#clinic');
   // A single clinic is already selected by HTML. Avoid unnecessary native
   // select interaction, while requiring the actual authorized clinic value.
   if(await selector.inputValue()!==clinicId)await selector.selectOption(clinicId);
   assert.equal(await selector.inputValue(),clinicId,'Receiving clinic selection');
   await clinicView.page.locator('#clinicForm button').click();
   // WebKit may report success for the form click before the async inbox render
   // completes; retain actionable diagnostics rather than an opaque timeout.
   try{
     await clinicView.page.waitForFunction(()=>{
      const text=document.querySelector('#status')?.textContent||'';
      return text==='Authorized clinic handovers loaded.'||
       text.includes('Currently verified')||text.includes('session')||
       text.includes('clinic membership')||text.includes('unavailable')||
       text.includes('Choose a clinic');
     },{timeout:30000});
    }catch(error){
     const diagnostic={pageClosed:clinicView.page.isClosed(),crashes:clinicView.crashes,
      errors:clinicView.errors,requestFailures:clinicView.requestFailures,
      browserConnected:clinicView.isolatedBrowser?clinicView.isolatedBrowser.isConnected():browser.isConnected(),
      error:String(error.message).slice(0,240)};
     if(!clinicView.page.isClosed()){
      try{diagnostic.status=await clinicView.page.locator('#status').innerText()}catch(e){diagnostic.statusError=e.message}
     }
     console.log('RC HANDOVER PAGE DIAGNOSTIC '+JSON.stringify(diagnostic));
     throw error;
    }
    const inboxStatus=await clinicView.page.locator('#status').innerText();
    if(inboxStatus!=='Authorized clinic handovers loaded.'){
     throw Error('Receiving clinic inbox status: '+inboxStatus+'; pageErrors='+JSON.stringify(clinicView.errors));
    }
   const acceptButton=clinicView.page.locator('#records article .actions button').filter({hasText:'Acknowledge receiving clinic acceptance'}).first();
   await acceptButton.waitFor({state:'visible',timeout:30000}).catch(async error=>{
    // A crashed WebKit renderer cannot evaluate DOM. Preserve the original
    // acceptance failure and report renderer state instead of masking it.
    let diagnostics={pageClosed:clinicView.page.isClosed(),crashes:clinicView.crashes,requestFailures:clinicView.requestFailures};
    if(!clinicView.page.isClosed()&&clinicView.crashes.length===0){
     try{
      diagnostics={...diagnostics,...await Promise.race([
       clinicView.page.evaluate(()=>({
        status:document.querySelector('#status')?.textContent?.slice(0,400),
        records:document.querySelector('#records')?.textContent?.slice(0,1200),
        recordsHidden:document.querySelector('#records')?.hidden,
        clinicSelected:!!document.querySelector('#clinic')?.value,
        clinicOptionCount:document.querySelector('#clinic')?.options.length,
       })),
       new Promise((_,reject)=>setTimeout(()=>reject(Error('diagnostic DOM read timed out')),3000))
      ])};
     }catch(diagError){diagnostics.diagnosticError=String(diagError.message).slice(0,180)}
    }
    throw Error('Receiving clinic acceptance UI unavailable on '+engine+': '+JSON.stringify(diagnostics)+'; original: '+String(error.message).slice(0,200));
   });
   pass('staff sees proposed handover in authenticated browser',await clinicView.page.locator('#records').innerText().then(x=>x.includes('proposed')));
   await clinicView.page.locator('#records article .actions button').filter({hasText:'Acknowledge receiving clinic acceptance'}).first().click();
   await clinicView.page.locator('#records').getByText('Handover state: received',{exact:false}).waitFor({timeout:30000});
   const history=await rpc('vfh_my_rescue_case_history',{p_emergency:id},owner.token);
   pass('browser acceptance persisted for rescuer via genuine JWT',history.ok&&history.data?.handover?.status==='received');
   pass('duplicate acceptance action removed from clinic UI',await clinicView.page.locator('#records article .actions button').filter({hasText:'Acknowledge receiving clinic acceptance'}).count()===0);
   await fits(clinicView.page,'Receiving clinic');
   pass('clinic page has no JS errors',clinicView.errors.length===0);
  }finally{await clinicView.ctx.close();if(clinicView.isolatedBrowser)await clinicView.isolatedBrowser.close()}
  const outsider=await visit(browser,other,'clinic-rescue-handover.html');
  try{
   await outsider.page.getByText('No clinic membership is available',{exact:false}).waitFor({timeout:30000});
   pass('unrelated account cannot select or see receiving clinic records',await outsider.page.locator('#clinic option').count()===0&&await outsider.page.locator('#records').isHidden());
   pass('outsider cannot read receiving clinic RPC',!(await rpc('vfh_my_clinic_rescue_handovers',{p_clinic:clinicId},other.token)).ok);
   pass('outsider private evidence metadata REST blocked',!(await api('/rest/v1/vfh_rescue_evidence?select=*','GET',undefined,other.token)).ok);
  }finally{await outsider.ctx.close();if(outsider.isolatedBrowser)await outsider.isolatedBrowser.close()}
  const unsigned=await visit(browser,null,'trust-score.html');
  try{
   await unsigned.page.getByText('Sign in through My Account',{exact:false}).waitFor({timeout:30000});
   pass('signed-out viewer never sees private trust score',await unsigned.page.locator('#panel').isHidden());
  }finally{await unsigned.ctx.close();if(unsigned.isolatedBrowser)await unsigned.isolatedBrowser.close()}
 }finally{if(browser)await browser.close()}
 console.log('A11 B10 INTEGRATED '+engine+' '+passed+' PASSED on disposable local Supabase');
})().catch(error=>{
 console.error('FAIL RC browser '+String(error.stack||error).replace(/[A-Za-z0-9_-]{48,}/g,'[REDACTED]'));
 process.exitCode=1;
});
