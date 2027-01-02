/* Owner-only vaccination browser acceptance: local GoTrue + PostgREST + Chromium only.
 * Synthetic records; no real patients, no clinical recommendations and no production calls.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase keys required');
let passed=0;
function pass(msg,ok){assert.ok(ok,msg);passed++;console.log('PASS vaccination browser '+msg);}
async function req(path,method='GET',body,token=anon){
 const response=await fetch(base+path,{
  method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',Prefer:'return=representation',
   ...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})
 });
 const raw=await response.text();let data=null;try{data=JSON.parse(raw);}catch{}
 return {ok:response.ok,data,status:response.status};
}
async function person(label){
 const email='vfh-vaccination-browser-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const created=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(created.ok,'Create synthetic local Auth user');
 const login=await req('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(login.ok&&login.data?.access_token,'Obtain real isolated GoTrue session');
 return {id:created.data.id,email,password,session:login.data,token:login.data.access_token};
}
async function signedInPage(browser,who){
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await grantLoopbackAccess(context,app);
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin==='https://fkktmbffvwyhgcbppwtv.supabase.co')return route.abort();
  if(u.origin!==app||!(u.pathname.endsWith('.html')||u.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch();
  const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  await route.fulfill({response,body,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();
 await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,email,password,id})=>{
  const sdk=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const db=sdk.createClient(base,anon);
  const login=await db.auth.signInWithPassword({email,password});
  if(login.error||!login.data.session)throw Error('Genuine local browser sign-in failed: '+(login.error?.code||login.error?.name||'no-session'));
  const identity=await db.auth.getUser();
  if(identity.error||identity.data.user?.id!==id)throw Error('Local browser identity verification failed');
 },{base,anon,email:who.email,password:who.password,id:who.id});
 await page.goto(app+'/medical-timeline.html',{waitUntil:'domcontentloaded'});
 await page.locator('#panel').waitFor({state:'visible',timeout:30000});
 await page.getByText('Your private medical history is current.').waitFor({timeout:30000});
 return {context,page};
}
function istOffsetDay(n){
 return new Date(Date.now()+330*60000+n*86400000).toISOString().slice(0,10);
}
async function main(){
 const [owner,stranger]=await Promise.all([person('owner'),person('stranger')]);
 const animals=await Promise.all([
  req('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic Vaccine Dog',species:'Dog'},owner.token),
  req('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic Vaccine Cat',species:'Cat'},owner.token),
  req('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic Foreign Animal',species:'Dog'},stranger.token)
 ]);
 assert.ok(animals.every(a=>a.ok&&a.data?.length===1),'Create isolated owner and stranger animal fixtures');
 const animalId=animals[0].data[0].id,secondId=animals[1].data[0].id;
 const browser=await chromium.launch();
 try{
  const owned=await signedInPage(browser,owner);
  try{
   const page=owned.page;
   await page.locator('#animal').selectOption(animalId);
   await page.locator('#vaccinations').getByText('No vaccination records yet.').waitFor({timeout:30000});
   pass('authenticated owner views own empty vaccination list',await page.locator('#vaccinations .entry').count()===0);
   pass('no automatic medical schedule is presented',(await page.locator('body').innerText()).includes('not a recommended vaccination schedule'));
   await page.locator('#vaccine').fill('Synthetic test vaccine');
   await page.locator('#administered').fill('2025-01-01');
   await page.locator('#reminder').fill(istOffsetDay(7));
   await page.locator('#vaccinationForm button').click();
   await page.locator('#vaccinationStatus').getByText('Private vaccination saved.').waitFor({timeout:30000});
   const original=page.locator('#vaccinations .entry').filter({hasText:'Synthetic test vaccine'});
   await original.waitFor({state:'visible',timeout:30000});
   pass('real authenticated browser creates and displays owner vaccination',await original.count()===1);
   pass('upcoming owner-entered reminder has status but no clinical schedule',(await original.innerText()).includes('Upcoming personal reminder date: '+istOffsetDay(7)));
   const recorded=await req('/rest/v1/animal_vaccinations?animal_id=eq.'+animalId, 'GET',undefined,owner.token);
   pass('owner browser vaccination persists through genuine RLS-backed API',recorded.ok&&recorded.data?.length===1);
   await page.reload({waitUntil:'domcontentloaded'});
   await page.locator('#panel').waitFor({state:'visible',timeout:30000});
   // The medical page intentionally does not persist the selected animal across
   // reloads. Reselect the exact owner fixture before assessing its history.
   await page.locator('#animal').selectOption(animalId);
   await page.locator('#vaccinations .entry').filter({hasText:'Synthetic test vaccine'}).waitFor({state:'visible',timeout:30000});
   pass('vaccination persists across genuine authenticated browser reload',true);
   await page.locator('#animal').selectOption(secondId);
   await page.locator('#vaccinations').getByText('No vaccination records yet.').waitFor({timeout:30000});
   pass('switching to other owned animal never mixes vaccination histories',await page.locator('#vaccinations .entry').count()===0);
   await page.locator('#animal').selectOption(animalId);
   await page.locator('#vaccinations .entry').filter({hasText:'Synthetic test vaccine'}).waitFor({state:'visible',timeout:30000});
   await page.locator('#vaccine').fill('Synthetic overdue reminder');
   await page.locator('#administered').fill('2025-01-01');
   await page.locator('#reminder').fill(istOffsetDay(-7));
   await page.locator('#vaccinationForm button').click();
   const overdue=page.locator('#vaccinations .entry').filter({hasText:'Synthetic overdue reminder'});
   await overdue.waitFor({state:'visible',timeout:30000});
   pass('past owner-entered reminder flagged without medical advice',(await overdue.innerText()).includes('Overdue personal reminder date: '+istOffsetDay(-7)));
   page.once('dialog',dialog=>dialog.accept());
   await overdue.getByRole('button',{name:'Remove vaccination record'}).click();
   await overdue.waitFor({state:'detached',timeout:30000});
   // refreshVaccinations() clears the list before the authorized read completes.
   // Wait for the retained record to render instead of checking during that gap.
   await original.waitFor({state:'visible',timeout:30000});
   pass('owner deletes a selected private vaccination without deleting others',await original.count()===1);
   page.once('dialog',dialog=>dialog.accept());
   await original.getByRole('button',{name:'Remove vaccination record'}).click();
   await page.locator('#vaccinations').getByText('No vaccination records yet.').waitFor({timeout:30000});
   pass('owner can remove all vaccination records',true);
   pass('medical page remains usable on mobile',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   await page.setViewportSize({width:1440,height:900});
   pass('medical page remains usable on desktop',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  }finally{await owned.context.close();}
  const other=await signedInPage(browser,stranger);
  try{
   pass('unrelated signed-in account cannot see copied private vaccination data',
    await other.page.locator('#vaccinations .entry').count()===0);
  }finally{await other.context.close();}
 }finally{await browser.close();}
 console.log('FEATURE13 VACCINATION AUTHENTICATED BROWSER TOTAL '+passed+' PASSED; real local GoTrue and Chromium only');
}
main().catch(error=>{console.error('FAIL vaccination browser '+String(error.stack||error).replace(/VFH-[A-F0-9]{32}/g,'[REDACTED_ID]'));process.exitCode=1;});
