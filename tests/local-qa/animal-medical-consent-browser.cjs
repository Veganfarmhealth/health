/* Feature 12: genuine local Supabase + Chromium cross-feature clinical consent link.
 * Only disposable users/records. No production or hosted APIs, no medical advice.
 */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Refusing nonlocal URL');
let n=0;function pass(name,ok){assert.ok(ok,name);n++;console.log('PASS animal-medical '+name)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
  Prefer:'return=representation',Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status};
}
async function createUser(tag){
 const email='animal-medical-'+tag+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok,'local user');
 const t=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(t.ok&&t.data?.access_token,'local login');
 return{id:u.data.id,email,password,token:t.data.access_token,session:t.data};
}
async function pageFor(browser,user,path){
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await grantLoopbackAccess(context,app);
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==app||!(url.pathname.endsWith('.html')||url.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch();
  const txt=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body:txt,contentType:url.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,email,password,id})=>{
  const sdk=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const db=sdk.createClient(base,anon);
  const login=await db.auth.signInWithPassword({email,password});
  if(login.error||!login.data.session)throw Error('Genuine local browser sign-in failed: '+(login.error?.code||login.error?.name||'no-session'));
  const identity=await db.auth.getUser();
  if(identity.error||identity.data.user?.id!==id)throw Error('Local browser identity verification failed');
 },{base,anon,email:user.email,password:user.password,id:user.id});
 await page.goto(app+path,{waitUntil:'domcontentloaded'});
 return{page,context};
}
(async()=>{
 const [owner,other,vet]=await Promise.all(['owner','other','vet'].map(createUser));
 const animals=await Promise.all([
  api('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic Consent Dog',species:'Dog'},owner.token),
  api('/rest/v1/customer_animals?select=*','POST',{name:'Unrelated Consent Cat',species:'Cat'},other.token)
 ]);
 assert.ok(animals.every(x=>x.ok&&x.data?.length===1),'owned animal fixtures');
 const animalId=animals[0].data[0].id,otherId=animals[1].data[0].id;
 const issued=await api('/rest/v1/rpc/issue_animal_health_id','POST',{p_animal_id:animalId},owner.token);
 assert.ok(issued.ok,'stable owner ID fixture');
 const now=new Date().toISOString();
 const clinic=await api('/rest/v1/clinics?select=*','POST',{
  name:'SYNTHETIC CLINICAL CONSENT CLINIC',doctor_details:'QA only',address:'Synthetic street',
  city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.0759,longitude:72.8777,
  consultation_fee_paise:0,services:['consultation'],species:['Dog'],
  doctor_name:'Synthetic veterinarian',registration_number:'QA-ONLY',
  registration_authority:'QA',identity_checked_at:now,registration_checked_at:now,
  qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',
  active:true,published:true
 },service);
 assert.ok(clinic.ok&&clinic.data?.length===1,'synthetic approved clinic');const clinicId=clinic.data[0].id;
 assert.ok((await api('/rest/v1/vetnow_staff','POST',{clinic_id:clinicId,user_id:vet.id,professional_role:'veterinarian'},service)).ok);
 const browser=await chromium.launch();
 try{
  const mine=await pageFor(browser,owner,'/animal-health-id.html');
  try{
   await mine.page.locator('#animals .card').waitFor({state:'visible',timeout:30000});
   const link=mine.page.getByRole('link',{name:'Manage clinic consent, vaccinations and clinical timeline'});
   pass('owned animal shows clinical-consent route',await link.isVisible());
   pass('private record route is bound to this animal',await link.getAttribute('href')==='medical-timeline.html?animal='+animalId);
   await link.click();
   await mine.page.locator('#panel').waitFor({state:'visible',timeout:30000});
   pass('authenticated medical timeline selects linked owned animal',await mine.page.locator('#animal').inputValue()===animalId);
   await mine.page.locator('#clinic').selectOption(clinicId);
   await mine.page.locator('#duration').selectOption('24');
   mine.page.once('dialog',d=>d.accept());
   await mine.page.getByRole('button',{name:'Authorize clinical care'}).click();
   await mine.page.getByText('Clinical consent saved; you may revoke it at any time.').waitFor({timeout:30000});
   const consent=await api('/rest/v1/animal_clinical_consents?select=id,clinic_id,revoked_at&animal_id=eq.'+animalId,'GET',undefined,owner.token);
   pass('clinic-specific clinical consent is persisted for real owner session',
    consent.ok&&consent.data?.length===1&&consent.data[0].clinic_id===clinicId&&!consent.data[0].revoked_at);
   const allowed=await api('/rest/v1/rpc/vfh_vet_has_care_consent','POST',{p_animal:animalId,p_clinic:clinicId},vet.token);
   pass('only assigned veterinarian gains active clinical consent',allowed.ok&&allowed.data===true);
   await mine.page.getByRole('button',{name:'Revoke clinical access'}).click();
   await mine.page.getByText('Future clinical access revoked.').waitFor({timeout:30000});
   const denied=await api('/rest/v1/rpc/vfh_vet_has_care_consent','POST',{p_animal:animalId,p_clinic:clinicId},vet.token);
   pass('owner revocation immediately blocks clinician future access',denied.ok&&denied.data===false);
   pass('mobile consent page has no horizontal overflow',await mine.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  }finally{await mine.context.close();}
  const foreign=await pageFor(browser,other,'/medical-timeline.html?animal='+animalId);
  try{
   await foreign.page.locator('#panel').waitFor({state:'visible',timeout:30000});
   pass('forged animal query parameter cannot select another account animal',
    await foreign.page.locator('#animal').inputValue()===otherId);
   const foreignConsent=await api('/rest/v1/animal_clinical_consents?select=id&animal_id=eq.'+animalId,'GET',undefined,other.token);
   pass('another account cannot enumerate owner clinical consents',foreignConsent.ok&&foreignConsent.data.length===0);
  }finally{await foreign.context.close();}
 }finally{await browser.close()}
 console.log('FEATURE12 ANIMAL MEDICAL CONSENT BROWSER TOTAL '+n+' PASSED; disposable GoTrue and Chromium only');
})().catch(err=>{console.error('FAIL animal medical integration '+String(err.stack||err));process.exitCode=1});
