/* Feature 17 customer referral journey: real local Auth, real PostgREST and axe. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {chromium}=require('playwright'),AxeBuilder=require('@axe-core/playwright').default;
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable credentials required');let count=0;
function pass(name,condition){assert.ok(condition,name);count++;console.log('PASS healthcare referral browser '+name)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status};
}
const rpc=(name,body,token)=>api('/rest/v1/rpc/'+name,'POST',body,token);
async function user(label){
 const email='qa-network-ui-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok);
 const t=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(t.ok);
 return{id:u.data.id,email,password,session:t.data,token:t.data.access_token};
}
const clinic=(name)=>({name,doctor_details:'Synthetic',address:'QA lane Mumbai',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.076,longitude:72.878,consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'QA',registration_number:'QA-NONREAL',registration_authority:'QA',identity_checked_at:new Date().toISOString(),registration_checked_at:new Date().toISOString(),qualifications_checked_at:new Date().toISOString(),clinic_checked_at:new Date().toISOString(),verification_status:'approved',active:true,published:true});
async function sessionPage(browser,who,viewport){
 const context=await browser.newContext({viewport,reducedMotion:'reduce'});
 await grantLoopbackAccess(context,app);
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.origin!=='http://127.0.0.1:4173'||!(u.pathname.endsWith('.html')||u.pathname.endsWith('.js')))return route.continue();
  const resp=await route.fetch();const body=(await resp.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response:resp,body,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();
 await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,email,password,id})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const db=createClient(base,anon);
  const login=await db.auth.signInWithPassword({email,password});
  if(login.error||!login.data.session)throw Error('Genuine local browser sign-in failed: '+(login.error?.code||login.error?.name||'no-session'));
  const identity=await db.auth.getUser();
  if(identity.error||identity.data.user?.id!==id)throw Error('Local browser identity verification failed');
 },{base,anon,email:who.email,password:who.password,id:who.id});
 await page.goto(app+'/healthcare-network.html',{waitUntil:'domcontentloaded'});
 return {context,page};
}
(async()=>{
 const [admin,owner,other,vet]=await Promise.all(['admin','owner','outsider','vet'].map(user));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const clinics=await api('/rest/v1/clinics?select=*','POST',[clinic('Synthetic Referral Source'),clinic('Synthetic Referral Destination')],service);
 assert.ok(clinics.ok&&clinics.data.length===2);const [source,dest]=clinics.data;
 assert.ok((await api('/rest/v1/vetnow_staff','POST',{clinic_id:dest.id,user_id:vet.id,professional_role:'veterinarian'},service)).ok);
 const animal=await api('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic patient',species:'Dog'},owner.token);
 assert.ok(animal.ok);const animalId=animal.data[0].id;
 const consent=await rpc('authorize_animal_clinical_care',{p_animal:animalId,p_clinic:source.id,p_hours:12},owner.token);assert.ok(consent.ok);
 const provider=await rpc('network_create_provider',{p_category:'veterinary_hospital',p_name:'Synthetic Provider Referral UI',p_address:'123 QA testing location',p_city:'Mumbai',p_state:'Maharashtra',p_pin:'400001',p_phone:null,p_website:null,p_description:'Not a real provider',p_species:['Dog'],p_capabilities:['consultation']},admin.token);assert.ok(provider.ok);
 assert.ok((await rpc('network_review_provider',{p_id:provider.data,p_approve:true,p_note:'Independent synthetic directory review'},admin.token)).ok);
 assert.ok((await rpc('network_review_clinic_link',{p_provider:provider.data,p_clinic:dest.id,p_approve:true,p_evidence:'Independent synthetic provider-clinic evidence'},admin.token)).ok);
 const browser=await chromium.launch();
 try{
  const ours=await sessionPage(browser,owner,{width:390,height:844});
  try{
   const page=ours.page;await page.locator('#referralWorkspace').waitFor({state:'visible',timeout:30000});
   await page.waitForFunction(()=>document.querySelector('#refDestination')?.options.length>1);
   pass('signed-in owner sees private referral workspace',await page.getByRole('heading',{name:'My private clinic referrals'}).isVisible());
   await page.locator('#refAnimal').selectOption(animalId);
   await page.locator('#refSource').selectOption(source.id);
   await page.locator('#refDestination').selectOption(provider.data+':'+dest.id);
   await page.locator('#refReason').fill('Synthetic owner-authorized specialized veterinary referral');
   await page.locator('#refConsent').check();
   await page.locator('#refSubmit').click();
   await page.getByText('Referral requested. The destination veterinarian must separately accept.',{exact:false}).waitFor({timeout:30000});
   pass('real browser submits owner-consented referral',await page.locator('#referralList article').count()===1);
   const records=await api('/rest/v1/healthcare_network_referrals?select=id,owner_id,destination_clinic_id,status','GET',undefined,owner.token);
   assert.ok(records.ok&&records.data?.length===1);
   pass('database record has correct owner and verified destination',records.data[0].owner_id===owner.id&&records.data[0].destination_clinic_id===dest.id);
   pass('unrelated account cannot read referral',(await api('/rest/v1/healthcare_network_referrals?select=id','GET',undefined,other.token)).data.length===0);
   const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   const blocking=axe.violations.filter(v=>v.impact==='serious'||v.impact==='critical');
   console.log('REFERRAL AXE '+JSON.stringify(axe.violations.map(v=>({id:v.id,impact:v.impact,targets:v.nodes.slice(0,3).map(n=>n.target.join(' '))}))));
   pass('private referral form has no serious or critical axe violations',blocking.length===0);
   pass('private referral form fits 390px viewport',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Revoke referral'}).click();
   await page.getByText('Referral revoked. Clinical access to this referral is disabled.').waitFor({timeout:30000});
   pass('owner can revoke from genuine browser',await page.locator('#referralList').innerText().then(x=>x.includes('cancelled')));
   pass('revoked referral unavailable to destination veterinarian',(await api('/rest/v1/healthcare_network_referrals?select=id','GET',undefined,vet.token)).data.length===0);
  }finally{await ours.context.close()}
  const foreign=await sessionPage(browser,other,{width:1440,height:900});
  try{
   await foreign.page.locator('#referralWorkspace').waitFor({state:'visible',timeout:30000});
   pass('unrelated customer browser has no private referral records',await foreign.page.locator('#referralList article').count()===0);
   pass('desktop private page has no horizontal overflow',await foreign.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  }finally{await foreign.context.close()}
 }finally{await browser.close()}
 console.log('FEATURE17 AUTHENTICATED REFERRAL BROWSER TOTAL '+count+' PASSED; synthetic local only');
})().catch(e=>{console.error('FAIL referral browser '+String(e.stack||e));process.exitCode=1});
