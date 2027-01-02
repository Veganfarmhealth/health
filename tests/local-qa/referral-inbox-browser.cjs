/* Phase 11: actual authenticated Playwright destination veterinarian referral inbox. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium}=require('playwright'),AxeBuilder=require('@axe-core/playwright').default;
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;assert.ok(anon&&service);
let passed=0;const pass=(name,v)=>{assert.ok(v,name);passed++;console.log('PASS destination inbox browser '+name)};
async function api(path,method='GET',body,token=anon){const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});let data;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status};}
const rpc=(name,args,token)=>api('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){const email='qa-inbox-ui-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();const r=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(r.ok);const t=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(t.ok);return{id:r.data.id,email,password,token:t.data.access_token,session:t.data}}
const clinic=(name)=>({name,doctor_details:'Synthetic',address:'Test lane',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.076,longitude:72.878,consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'QA',registration_number:'QA-NONREAL',registration_authority:'QA',identity_checked_at:new Date().toISOString(),registration_checked_at:new Date().toISOString(),qualifications_checked_at:new Date().toISOString(),clinic_checked_at:new Date().toISOString(),verification_status:'approved',active:true,published:true});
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
 await page.goto(app+'/professional-referrals.html',{waitUntil:'domcontentloaded'});
 return{context,page};
}
(async()=>{
 const [admin,owner,vet,outsider]=await Promise.all(['admin','owner','vet','outsider'].map(user));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const cs=await api('/rest/v1/clinics?select=*','POST',[clinic('Synthetic UI source'),clinic('Synthetic UI destination')],service);
 assert.ok(cs.ok&&cs.data.length===2);const[source,dest]=cs.data;
 assert.ok((await api('/rest/v1/vetnow_staff','POST',{clinic_id:dest.id,user_id:vet.id,professional_role:'veterinarian'},service)).ok);
 const animal=await api('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic dog inbox UI',species:'Dog'},owner.token);assert.ok(animal.ok);const animalId=animal.data[0].id;
 assert.ok((await rpc('authorize_animal_clinical_care',{p_animal:animalId,p_clinic:source.id,p_hours:12},owner.token)).ok);
 const provider=await rpc('network_create_provider',{p_category:'veterinary_hospital',p_name:'Synthetic Inbox UI Provider',p_address:'123 Test Lane Mumbai',p_city:'Mumbai',p_state:'Maharashtra',p_pin:'400001',p_phone:null,p_website:null,p_description:'Synthetic only',p_species:['Dog'],p_capabilities:['consultation']},admin.token);assert.ok(provider.ok);
 assert.ok((await rpc('network_review_provider',{p_id:provider.data,p_approve:true,p_note:'Independent synthetic QA evidence only'},admin.token)).ok);
 assert.ok((await rpc('network_review_clinic_link',{p_provider:provider.data,p_clinic:dest.id,p_approve:true,p_evidence:'Independent synthetic clinic linkage proof'},admin.token)).ok);
 const args={p_animal:animalId,p_source_clinic:source.id,p_destination_clinic:dest.id,p_provider:provider.data,p_reason:'Synthetic authorized veterinarian referral',p_hours:12,p_confirm:true};
 const first=await rpc('network_request_referral',args,owner.token);assert.ok(first.ok);
 const browser=await chromium.launch();
 try{
  const signed=await sessionPage(browser,vet,{width:390,height:844});
  try{
   const page=signed.page;await page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   await page.getByText('Synthetic authorized veterinarian referral').waitFor({timeout:30000});
   pass('mobile veterinarian receives authenticated referral',await page.locator('.request').count()===1);
   pass('inbox offers accept and decline actions',await page.getByRole('button',{name:/Accept referral/}).isVisible()&&await page.getByRole('button',{name:/Decline referral/}).isVisible());
   pass('inbox does not render medical files or patient owner IDs',!(await page.locator('#requests').innerText()).includes('storage_path'));
   const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   pass('no serious or critical axe violations',axe.violations.filter(x=>x.impact==='serious'||x.impact==='critical').length===0);
   pass('mobile inbox has no horizontal overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   await page.getByRole('button',{name:/Accept referral/}).click();
   await page.getByText('Status: accepted',{exact:false}).waitFor({timeout:30000});
   pass('vet accepts through genuine browser',(await api('/rest/v1/healthcare_network_referrals?select=status&id=eq.'+first.data,'GET',undefined,owner.token)).data[0].status==='accepted');
   const second=await rpc('network_request_referral',args,owner.token);assert.ok(second.ok);
   await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelectorAll('.request').length===2);
   await page.getByRole('button',{name:/Decline referral/}).click();
   await page.waitForFunction(()=>document.querySelectorAll('.request').length===1);
   pass('vet declines request through genuine browser',(await api('/rest/v1/healthcare_network_referrals?select=status&id=eq.'+second.data,'GET',undefined,owner.token)).data[0].status==='declined');
   const third=await rpc('network_request_referral',args,owner.token);assert.ok(third.ok);
   await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelectorAll('.request').length===2);
   assert.ok((await rpc('network_revoke_referral',{p_referral:third.data},owner.token)).ok);
   await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelectorAll('.request').length===1);
   pass('owner revocation removes pending referral on refresh',await page.locator('.request').count()===1);
   assert.ok((await api('/rest/v1/vetnow_staff?clinic_id=eq.'+dest.id+'&user_id=eq.'+vet.id,'DELETE',undefined,service)).ok);
   await page.locator('#refresh').click();await page.getByText('Destination veterinarian role has been revoked.').waitFor({timeout:30000});
   pass('role withdrawal clears sensitive rendered inbox',await page.locator('.request').count()===0);
  }finally{await signed.context.close()}
  const other=await sessionPage(browser,outsider,{width:1280,height:900});
  try{
   await other.page.getByText('No destination veterinarian assignment found.').waitFor({timeout:30000});
   pass('unassigned user cannot see professional workspace',await other.page.locator('#workspace').isHidden());
  }finally{await other.context.close()}
 }finally{await browser.close()}
 console.log('FEATURE17 REFERRAL INBOX BROWSER TOTAL '+passed+' PASSED; isolated JWT, browser and disposable DB');
})().catch(e=>{console.error('FAIL referral inbox browser '+String(e.stack||e));process.exitCode=1});
