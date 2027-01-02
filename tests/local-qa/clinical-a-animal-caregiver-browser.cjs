/* Features 12+13: true local Auth + mobile Chromium owner caregiver acceptance, submission and revocation. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',site='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Refusing hosted environment');
let n=0;function pass(label,ok){assert.ok(ok,label);n++;console.log('PASS animal caregiver browser '+label)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
 Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
 ...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;const raw=await r.text();try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
async function user(label){
 const email='qa-caregiver-browser-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const made=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(made.ok);
 const login=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(login.ok&&login.data.access_token);
 return{id:made.data.id,email,password,token:login.data.access_token,session:login.data};
}
async function open(browser,person){
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 await grantLoopbackAccess(context,site);
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==site||!(url.pathname.endsWith('.html')||url.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch();const body=(await response.text())
   .replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:url.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();
 await page.goto(site+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,email,password,id})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const db=createClient(base,anon);
  const login=await db.auth.signInWithPassword({email,password});
  if(login.error||!login.data.session)throw Error('Genuine local browser sign-in failed: '+(login.error?.code||login.error?.name||'no-session'));
  const identity=await db.auth.getUser();
  if(identity.error||identity.data.user?.id!==id)throw Error('Local browser identity verification failed');
 },{base,anon,email:person.email,password:person.password,id:person.id});
 await page.goto(site+'/animal-caregiver.html',{waitUntil:'domcontentloaded'});
 await page.locator('#workspace').waitFor({state:'visible',timeout:30000});
 return{context,page};
}
(async()=>{
 const [owner,carer,other]=await Promise.all(['owner','carer','stranger'].map(user));
 const registered=await req('/rest/v1/customer_animals?select=id','POST',
  {name:'Browser caregiver test dog',species:'Dog'},owner.token);
 assert.ok(registered.ok&&registered.data.length===1);const aid=registered.data[0].id;
 const browser=await chromium.launch();
 try{
  const denied=await open(browser,other);
  try{
   pass('foreign signed-in account sees no owned or caregiver animals',
    await denied.page.locator('#ownerArea').isHidden()&&await denied.page.locator('#caregiverArea').isHidden());
  }finally{await denied.context.close()}
  const own=await open(browser,owner);let token;
  try{
   await own.page.locator('#ownerArea').waitFor({state:'visible',timeout:30000});
   await own.page.locator('#ownerAnimal').selectOption(aid);
   await own.page.locator('#inviteConfirm').check();
   await own.page.locator('#inviteButton').click();
   await own.page.getByText('Invitation created. Copy it once and send it privately.').waitFor({timeout:30000});
   token=await own.page.locator('#token').inputValue();
   pass('mobile owner creates genuine one-time private animal caregiver token',/^vfh-caregiver:v1:[0-9a-f]{48}$/.test(token));
   pass('mobile caregiver consent page has no horizontal overflow',
    await own.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   pass('grant list exposes no owner clinical records',!(await own.page.locator('#ownerGrants').innerText()).includes('prescription'));
   const car=await open(browser,carer);
   try{
    await car.page.locator('#acceptToken').fill(token);
    await car.page.locator('#acceptConfirm').check();
    await car.page.locator('#acceptButton').click();
    await car.page.getByText('Caregiver access accepted for observation-only updates.').waitFor({timeout:30000});
    await car.page.locator('#caregiverArea').waitFor({state:'visible',timeout:30000});
    pass('genuine invited caregiver sees only safe animal label',
      await car.page.locator('#caregiverAnimal option').count()===1 &&
      (await car.page.locator('#caregiverAnimal').inputValue())===aid);
    await car.page.locator('#appetite').selectOption('reduced');
    await car.page.locator('#activity').selectOption('normal');
    await car.page.locator('#symptoms').fill('Synthetic visible appetite change');
    await car.page.locator('#observation').fill('Observed a synthetic animal for QA');
    await car.page.locator('#observeButton').click();
    await car.page.getByText('Private caregiver observation saved with your authenticated authorship.').waitFor({timeout:30000});
    const saved=await req('/rest/v1/animal_recovery_updates?select=id,author_id,symptoms&animal_id=eq.'+aid,
      'GET',undefined,owner.token);
    pass('authenticated caregiver browser creates actual owner-private recovery entry',
      saved.ok&&saved.data.length===1&&saved.data[0].author_id===carer.id);
    await own.page.locator('#refresh').evaluate(button=>{button.click();button.click();});
    await own.page.locator('#ownerGrants').getByRole('button',{name:'Revoke caregiver permission'}).waitFor({timeout:30000});
    await own.page.locator('#ownerGrants').getByRole('button',{name:'Revoke caregiver permission'}).click();
    await own.page.getByText('Caregiver permission revoked.').waitFor({timeout:30000});
    const persisted=await req('/rest/v1/animal_caregiver_grants?select=revoked_at&animal_id=eq.'+aid,'GET',undefined,owner.token);
    pass('overlapping refreshes preserve successful persisted revocation',persisted.ok&&persisted.data.length===1&&!!persisted.data[0].revoked_at);
    await car.page.locator('#refresh').click();
    await car.page.locator('#caregiverArea').waitFor({state:'hidden',timeout:30000});
    pass('owner revocation immediately removes caregiver form from an active mobile session',
      await car.page.locator('#caregiverArea').isHidden());
    const direct=await req('/rest/v1/rpc/record_caregiver_recovery','POST',
      {p_animal:aid,p_appetite:'normal',p_activity:'normal',p_symptoms:null,p_note:null},carer.token);
    pass('revoked caregiver active JWT denied by backend, not only UI',!direct.ok);
   }finally{await car.context.close()}
  }finally{await own.context.close()}
 }finally{await browser.close()}
 console.log('FEATURE12/13 AUTHENTICATED MOBILE CAREGIVER BROWSER '+n+' PASSED');
})().catch(err=>{console.error('FAIL clinical caregiver browser '+String(err.stack||err).replace(/[A-Za-z0-9_-]{48,}/g,'[REDACTED]'));process.exitCode=1});
