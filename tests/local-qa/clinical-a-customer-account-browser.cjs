/* A-06: genuine disposable Supabase Auth + Chromium customer account regression.
 * No hosted database, no stubbed Auth/RLS; synthetic accounts and clinic only.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',site='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Isolated local keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted test environment refused');
let passed=0;function pass(label,ok){assert.ok(ok,label);passed++;console.log('PASS clinical customer account '+label)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
  Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;const raw=await r.text();try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(fn,body,token)=>req('/rest/v1/rpc/'+fn,'POST',body,token);
async function user(label){
 const email='qa-a06-customer-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const login=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(login.ok&&login.data.access_token);
 return{id:a.data.id,email,password,session:login.data,token:login.data.access_token};
}
async function sessionPage(browser,person,width=390,route='account.html'){
 const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
 await grantLoopbackAccess(context,site);
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==site||!(u.pathname.endsWith('.html')||u.pathname.endsWith('.js')))return route.continue();
  const r=await route.fetch();
  const body=(await r.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response:r,body,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();
 const diagnostics={pageErrors:0,failedRequests:0,authFailures:0,restFailures:0,servedAccount:false};
 page.on('pageerror',()=>diagnostics.pageErrors++);
 page.on('requestfailed',()=>diagnostics.failedRequests++);
 page.on('response',r=>{const u=new URL(r.url());if(u.origin===base&&r.status()>=400){if(u.pathname.startsWith('/auth/'))diagnostics.authFailures++;if(u.pathname.startsWith('/rest/'))diagnostics.restFailures++;}});

 await page.goto(site+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,email,password,id})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const client=createClient(base,anon);
  const login=await client.auth.signInWithPassword({email,password});
  if(login.error||!login.data.session)throw Error('Genuine browser Auth failed: '+(login.error?.code||login.error?.name||'no-session'));
  const verified=await client.auth.getUser();
  if(verified.error||verified.data.user?.id!==id)throw Error('Browser identity verification failed');
 },{base,anon,email:person.email,password:person.password,id:person.id});
 const response=await page.goto(site+'/'+route,{waitUntil:'domcontentloaded'});
 try{
  diagnostics.servedAccount=!!response&&response.ok()&&(await response.text()).includes('id="verifiedEmail"');
  assert.ok(diagnostics.servedAccount,'Served account HTML must contain verified email control');
  await page.locator('#account').waitFor({state:'visible',timeout:30000});
  await page.waitForFunction(expected=>document.querySelector('#verifiedEmail')?.value===expected,person.email,{timeout:30000});
 }catch(err){
  const state=await page.evaluate(()=>({path:location.pathname,accountVisible:!!document.querySelector('#account')&&!document.querySelector('#account').hidden,loginVisible:!!document.querySelector('#login')&&!document.querySelector('#login').hidden,emailControl:!!document.querySelector('#verifiedEmail'),emailPopulated:!!document.querySelector('#verifiedEmail')?.value})).catch(()=>({unavailable:true}));
  console.error('ACCOUNT READINESS DIAGNOSTICS '+JSON.stringify({ ...diagnostics,state}));
  await context.close();throw err;
 }
 return{context,page};
}
(async()=>{
 const [owner,foreign,reception]=await Promise.all(['owner','stranger','reception'].map(user));
 const now=new Date().toISOString(),soon=h=>new Date(Date.now()+h*3600000).toISOString();
 const clinic=await req('/rest/v1/clinics?select=id','POST',{
  name:'QA A-06 Animal Clinic',doctor_details:'Synthetic registered veterinarian',address:'Synthetic Street',
  city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.08,longitude:72.88,
  consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'Synthetic veterinarian',
  registration_number:'SYNTHETIC-NOT-REAL',registration_authority:'QA-ONLY',identity_checked_at:now,
  registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,
  verification_status:'approved',active:true,published:true},service);
 assert.ok(clinic.ok&&clinic.data.length===1);const cid=clinic.data[0].id;
 const staff=await req('/rest/v1/vetnow_staff','POST',{clinic_id:cid,user_id:reception.id,professional_role:'receptionist'},service);
 assert.ok(staff.ok);
 const slots=await req('/rest/v1/vetnow_slots?select=id,starts_at','POST',[
  {clinic_id:cid,starts_at:soon(2),ends_at:soon(2.5),capacity:4,is_open:true},
  {clinic_id:cid,starts_at:soon(4),ends_at:soon(4.5),capacity:4,is_open:true}],service);
 assert.ok(slots.ok&&slots.data.length===2);
 const requests=await req('/rest/v1/appointment_requests?select=id','POST',[
  {user_id:owner.id,clinic_id:cid,animal_name:'QA Dog',reason:'Synthetic examination',slot_id:slots.data[0].id,requested_at:slots.data[0].starts_at},
  {user_id:owner.id,clinic_id:cid,animal_name:'QA Dog',reason:'Synthetic follow up',slot_id:slots.data[1].id,requested_at:slots.data[1].starts_at}],owner.token);
 assert.ok(requests.ok&&requests.data.length===2);
 for(const a of requests.data){const confirmed=await rpc('clinic_appointment_action',{p_id:a.id,p_status:'confirmed',p_note:''},reception.token);assert.ok(confirmed.ok&&confirmed.data===true)}
 const check=await rpc('reception_check_in',{p_appointment_id:requests.data[0].id,p_clinic_id:cid},reception.token);
 assert.ok(check.ok&&check.data===true);
 const browser=await chromium.launch();try{
  const signed=await sessionPage(browser,owner);try{
   const page=signed.page;
   pass('verified email shown read-only for current Auth account',
     await page.locator('#verifiedEmail').inputValue()===owner.email&&
     await page.locator('#verifiedEmail').getAttribute('readonly')!==null);
   await page.locator('#profile [name=full_name]').fill('   Synthetic QA Owner   ');
   await page.locator('#profile [name=phone]').fill('+91 98765 43210');
   await page.locator('#profile [name=city]').fill('  Mumbai  ');
   await page.locator('#profile button[type=submit]').click();
   await page.locator('#profileStatus').getByText('Profile saved successfully.').waitFor({timeout:20000});
   const saved=await req('/rest/v1/customer_profiles?select=full_name,phone,city,user_id&user_id=eq.'+owner.id,
    'GET',undefined,owner.token);
   pass('validated profile persisted with genuine RLS-backed user ID',
     saved.ok&&saved.data.length===1&&saved.data[0].full_name==='Synthetic QA Owner'&&
     saved.data[0].city==='Mumbai');
   await page.locator('#newEmail').fill(owner.email);
   await page.locator('#changeEmailButton').click();
   await page.getByText('This is already your account email.').waitFor({timeout:20000});
   pass('verified email change refuses same address without altering primary email',
     (await page.locator('#verifiedEmail').inputValue())===owner.email);
   await page.locator('#animal [name=name]').fill('QA Dog');
   await page.locator('#animal [name=species]').selectOption('Dog');
   await page.locator('#animal [name=notes]').fill('Synthetic observation only');
   await page.locator('#animalSave').click();
   await page.locator('#animalStatus').getByText('Animal saved.').waitFor({timeout:20000});
   const animals=await req('/rest/v1/customer_animals?select=id,name,user_id&user_id=eq.'+owner.id,'GET',undefined,owner.token);
   pass('registers exactly one genuine animal, no duplicate account fixture',
     animals.ok&&animals.data.length===1&&animals.data[0].name==='QA Dog');
   const animalId=animals.data[0].id;
   await page.locator('#animals a[href="animal-health-id.html?animal='+animalId+'"]').waitFor({state:'attached',timeout:25000});
   const actualLinks=await page.locator('#animals a').evaluateAll(links=>links.map(link=>link.getAttribute('href')));
   pass('saved animal offers the original private identity and clinical workspace',
     ['animal-health-id.html?animal='+animalId,
      'medical-timeline.html?animal='+animalId,
      'animal-caregiver.html?animal='+animalId].every(path=>actualLinks.includes(path)));
   await page.locator('#appointmentList .appointment-row').first().waitFor({timeout:25000});
   pass('authenticated appointment history shows real confirmed appointments',
     (await page.locator('#appointmentList').innerText()).includes('QA A-06 Animal Clinic'));
   pass('checked-in appointment shows queue status from private database',
     (await page.locator('#appointmentList').innerText()).includes('Queue token'));
   pass('not-yet-checked-in confirmed appointment links to scoped arrival QR',
     (await page.locator('#appointmentList a[href="appointment-qr.html?appointment='+requests.data[1].id+'"]').count())===1);
   for(const width of [320,360,390,430,768,1440]){
    await page.setViewportSize({width,height:900});
    pass('account and saved animals layout fits width '+width,
     await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   }
   await page.goto(site+'/account.html#profile',{waitUntil:'domcontentloaded'});
   await page.locator('#account').waitFor({state:'visible',timeout:20000});
   pass('deep-linked #profile retains editable authenticated account',await page.locator('#profile').isVisible());
   await page.goto(site+'/account.html#animals',{waitUntil:'domcontentloaded'});
   await page.locator('#animals a[href="animal-caregiver.html?animal='+animalId+'"]').waitFor({timeout:25000});
   pass('deep-linked #animals loads saved private animal records',await page.locator('#animals .appointment-row').count()===1);
   await page.goto(site+'/account.html#appointments',{waitUntil:'domcontentloaded'});
   await page.locator('#appointmentList .appointment-row').first().waitFor({timeout:25000});
   pass('deep-linked #appointments retains authenticated appointment history',await page.locator('#appointmentList .appointment-row').count()===2);
   await page.locator('#logout').click();
   await page.locator('#login').waitFor({state:'visible',timeout:20000});
   pass('account logout hides previously loaded private content',await page.locator('#account').isHidden());
  }finally{await signed.context.close()}
  const other=await sessionPage(browser,foreign,390,'account.html#profile');
  try{
   pass('foreign signed-in account cannot see original profile',
     await other.page.locator('#verifiedEmail').inputValue()===foreign.email&&
     await other.page.locator('#profile [name=full_name]').inputValue()==='');
   pass('foreign account cannot see owner animals or appointments',
     !(await other.page.locator('#animals').innerText()).includes('QA Dog') &&
     !(await other.page.locator('#appointmentList').innerText()).includes('QA A-06 Animal Clinic'));
   const read=await req('/rest/v1/customer_profiles?select=user_id&user_id=eq.'+owner.id,'GET',undefined,foreign.token);
   pass('cross-account DB profile read returns no rows',read.ok&&read.data.length===0);
  }finally{await other.context.close()}
  const fresh=await req('/auth/v1/token?grant_type=password','POST',{email:owner.email,password:owner.password});
  assert.ok(fresh.ok&&fresh.data.access_token);
  owner.session=fresh.data;
  const returning=await sessionPage(browser,owner,390,'account.html#profile');
  try{
   await returning.page.waitForFunction(()=>document.querySelector('#profile [name=full_name]')?.value==='Synthetic QA Owner' &&
     document.querySelector('#profile [name=city]')?.value==='Mumbai',{timeout:25000});
   pass('profile persists after signing out and signing back in',
     await returning.page.locator('#profile [name=full_name]').inputValue()==='Synthetic QA Owner' &&
     await returning.page.locator('#profile [name=city]').inputValue()==='Mumbai');
  }finally{await returning.context.close()}
 }finally{await browser.close()}
 console.log('A-06 CUSTOMER ACCOUNT AUTHENTICATED BROWSER '+passed+' PASSED');
})().catch(err=>{console.error('FAIL A-06 customer account '+String(err.stack||err).replace(/[A-Za-z0-9_-]{48,}/g,'[REDACTED]'));process.exitCode=1});
