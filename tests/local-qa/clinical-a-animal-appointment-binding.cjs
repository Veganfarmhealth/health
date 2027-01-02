/* A-06: anonymous-name ambiguity eliminated by owner-backed immutable UUID booking. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',site='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted environment refused');
let n=0;function pass(x,p){assert.ok(p,x);n++;console.log('PASS animal appointment linkage '+x)}
async function api(path,method='GET',data,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',
 ...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});
 let body;const raw=await r.text();try{body=JSON.parse(raw)}catch{body=raw}
 return{ok:r.ok,status:r.status,data:body};
}
async function user(label){
 const email='qa-animal-appointment-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const s=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok&&s.data.access_token);
 return{id:a.data.id,email,password,token:s.data.access_token,session:s.data};
}
async function sessionPage(browser,owner,path){
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await grantLoopbackAccess(context,site);
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==site||!(u.pathname.endsWith('.html')||u.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch(),body=(await response.text())
   .replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();
 await page.goto(site+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,email,password,id})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const client=createClient(base,anon);
  const login=await client.auth.signInWithPassword({email,password});
  if(login.error||!login.data.session)throw Error('Genuine browser Auth failed: '+(login.error?.code||login.error?.name||'no-session'));
  const verified=await client.auth.getUser();
  if(verified.error||verified.data.user?.id!==id)throw Error('Browser identity verification failed');
 },{base,anon,email:owner.email,password:owner.password,id:owner.id});
 await page.goto(site+'/'+path,{waitUntil:'domcontentloaded'});
 return{context,page};
}
(async()=>{
 const [owner,outsider]=await Promise.all(['owner','outsider'].map(user));
 const animals=await api('/rest/v1/customer_animals?select=id','POST',[
  {name:'Same Name Animal',species:'Dog'},{name:'Same Name Animal',species:'Cat'}],owner.token);
 assert.ok(animals.ok&&animals.data.length===2);
 const foreignAnimal=await api('/rest/v1/customer_animals?select=id','POST',{name:'Same Name Animal',species:'Dog'},outsider.token);
 assert.ok(foreignAnimal.ok&&foreignAnimal.data.length===1);
 const now=new Date().toISOString(),future=h=>new Date(Date.now()+h*3600000).toISOString();
 const clinic=await api('/rest/v1/clinics?select=id','POST',{
  name:'QA Animal Appointment Clinic',doctor_details:'Synthetic qualified veterinarian',address:'Synthetic Street',
  city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.07,longitude:72.88,
  consultation_fee_paise:0,services:['consultation'],species:['Dog','Cat'],
  doctor_name:'Synthetic',registration_number:'QA-NOT-REAL',registration_authority:'QA',
  identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,
  verification_status:'approved',active:true,published:true},service);
 assert.ok(clinic.ok&&clinic.data.length===1);const cid=clinic.data[0].id;
 const slots=await api('/rest/v1/vetnow_slots?select=id,starts_at','POST',[
  {clinic_id:cid,starts_at:future(2),ends_at:future(2.5),capacity:4,is_open:true},
  {clinic_id:cid,starts_at:future(4),ends_at:future(4.5),capacity:4,is_open:true},
  {clinic_id:cid,starts_at:future(6),ends_at:future(6.5),capacity:4,is_open:true}],service);
 assert.ok(slots.ok&&slots.data.length===3);
 const reqData=(id,slot)=>({user_id:owner.id,clinic_id:cid,animal_name:'Same Name Animal',
  animal_id:id,reason:'Synthetic isolated consultation',slot_id:slot.id,requested_at:slot.starts_at});
 const bad=await api('/rest/v1/appointment_requests?select=id','POST',reqData(foreignAnimal.data[0].id,slots.data[0]),owner.token);
 pass('owned-animal mismatch rejected by definer trigger',!bad.ok);
 const rescueBad=await api('/rest/v1/appointment_requests?select=id','POST',
  {...reqData(animals.data[0].id,slots.data[0]),rescue_case:true,rescue_species:'Dog'},owner.token);
 pass('rescue booking cannot claim owner animal UUID',!rescueBad.ok);
 const booking=await api('/rest/v1/appointment_requests?select=id,animal_id','POST',
  reqData(animals.data[0].id,slots.data[0]),owner.token);
 pass('owner books exact registered animal UUID',booking.ok&&booking.data.length===1&&booking.data[0].animal_id===animals.data[0].id);
 const historical=await api('/rest/v1/appointment_requests?select=id,animal_id','POST',
  {...reqData(null,slots.data[1]),animal_id:null},owner.token);
 pass('legacy name-only appointment remains supported without fake matching',
  historical.ok&&historical.data.length===1&&historical.data[0].animal_id===null);
 const attempt=await api('/rest/v1/appointment_requests?id=eq.'+booking.data[0].id,'PATCH',
  {animal_id:animals.data[1].id},service);
 pass('existing appointment animal identity immutable even to direct privileged PATCH',!attempt.ok);
 const foreignRead=await api('/rest/v1/appointment_requests?select=id&animal_id=eq.'+animals.data[0].id,'GET',undefined,outsider.token);
 pass('foreign customer sees zero appointments',foreignRead.ok&&foreignRead.data.length===0);
 const browser=await chromium.launch();
 try{
  const original=await sessionPage(browser,owner,'account.html?animal='+animals.data[0].id+'#appointments');
  try{
   const page=original.page;await page.locator('#account').waitFor({state:'visible',timeout:30000});
   await page.locator('#appointmentList .appointment-row').waitFor({state:'visible',timeout:30000});
   pass('saved-animal history includes only appointments explicitly linked to requested UUID',
    await page.locator('#appointmentList .appointment-row').count()===1);
   pass('legacy same-name booking not falsely linked',
    (await page.locator('#appointmentList').innerText()).includes('Historical name-only bookings are not automatically linked.'));
  }finally{await original.context.close()}
  const when=slots.data[2];
  const date=new Date(+new Date(when.starts_at)+19800000).toISOString().slice(0,10);
  const bookingPage=await sessionPage(browser,owner,'appointment.html?clinic='+cid+'&date='+date);
  try{
   const page=bookingPage.page;await page.locator('#details').waitFor({state:'visible',timeout:30000});
   pass('same-name animals show separate UUID options',await page.locator('#animal option').count()===2&&
    await page.locator('#animal option').evaluateAll(opts=>opts[0].value!==opts[1].value));
   await page.locator('#animal').selectOption(animals.data[1].id);
   await page.waitForFunction(id=>[...document.querySelectorAll('#when option')].some(o=>o.value===id),when.id,{timeout:30000});
   await page.locator('#when').selectOption(when.id);
   await page.locator('#reason').fill('Synthetic second pet follow up');
   await page.locator('#confirmReview').check();
   let releaseBooking,seenBooking,posts=0;
   const held=new Promise(resolve=>{releaseBooking=resolve});
   const reached=new Promise(resolve=>{seenBooking=resolve});
   const endpoint='**/rest/v1/appointment_requests?*';
   await page.route(endpoint,async route=>{
    if(route.request().method()!=='POST')return route.continue();
    posts++;const response=await route.fetch();seenBooking();await held;await route.fulfill({response});
   });
   await page.locator('#submitBooking').click();
   await reached;
   await page.locator('#refreshSlots').click();
   await page.waitForFunction(()=>!document.querySelector('#slotStatus').textContent.includes('Loading'));
   pass('refresh cannot reenable booking while submission is pending',await page.locator('#submitBooking').isDisabled());
   await page.evaluate(()=>document.querySelector('#form').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true})));
   releaseBooking();
   await page.locator('#ticket').waitFor({state:'visible',timeout:30000});
   pass('repeated submit event sends exactly one authenticated booking request',posts===1);
   await page.unroute(endpoint);
   await page.locator('#ticket').waitFor({state:'visible',timeout:30000});
   const persisted=await api('/rest/v1/appointment_requests?select=animal_id&slot_id=eq.'+when.id,'GET',undefined,owner.token);
   pass('browser booking persists the selected pet UUID instead of ambiguous name',
    persisted.ok&&persisted.data.length===1&&persisted.data[0].animal_id===animals.data[1].id);
  }finally{await bookingPage.context.close()}
 }finally{await browser.close()}
 console.log('A-06 IMMUTABLE ANIMAL APPOINTMENT BINDING '+n+' PASSED');
})().catch(e=>{console.error('FAIL animal appointment binding '+String(e.stack||e).replace(/[A-Za-z0-9_-]{48,}/g,'[REDACTED]'));process.exitCode=1});
