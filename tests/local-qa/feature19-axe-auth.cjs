const grantLoopbackAccess=require('./grant-loopback-access.cjs');
/* Feature 19: axe against genuine authenticated, dynamically rendered UI.
 * 5 synthetic GoTrue users; real RLS / professional roles from disposable DB.
 * No fake API responses or production network requests. Not assistive-technology certification.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {chromium}=require('playwright'),AxeBuilder=require('@axe-core/playwright').default;
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const api='http://127.0.0.1:54321',app='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local keys required');
let scans=0,checks=0,productionCalls=0;
function verify(label,good){assert.ok(good,label);checks++;console.log('PASS authenticated a11y '+label)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(api+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status};
}
async function createUser(label){
 const email='a11y-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(u.ok,'create synthetic user '+label);
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(s.ok&&s.data?.access_token,'real local session '+label);
 return{id:u.data.id,email,password,session:s.data,token:s.data.access_token};
}
async function browserContext(browser,who,viewport){
 const context=await browser.newContext({viewport,reducedMotion:'reduce'});
 await grantLoopbackAccess(context,'http://127.0.0.1:4173');
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>{productionCalls++;return route.abort()});
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin==='https://fkktmbffvwyhgcbppwtv.supabase.co'){productionCalls++;return route.abort();}
  if(u.origin!==app||!(/\.(html|js)$/.test(u.pathname)))return route.continue();
  const response=await route.fetch();
  const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',api)
    .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon)
    ; // Real multi-admin application and MFA gate are unmodified.
  return route.fulfill({response,body,contentType:u.pathname.endsWith('.js')?'application/javascript':'text/html'});
 });
 const page=await context.newPage();
 await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({api,anon,session})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
  const db=createClient(api,anon);
  const r=await db.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
  if(r.error||!r.data.session)throw Error('Real Auth session did not persist');
 },{api,anon,session:who.session});
 return{context,page};
}
async function scan(page,role,path,locator){
 await page.goto(app+path,{waitUntil:'domcontentloaded'});
 if(locator)await page.locator(locator).waitFor({state:'visible',timeout:30000});
 const report=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
 const blocking=report.violations.filter(v=>v.impact==='serious'||v.impact==='critical');
 scans++;
 console.log('AXE AUTH '+role+' '+path+' '+page.viewportSize().width+' '+JSON.stringify(report.violations.map(v=>({rule:v.id,impact:v.impact,nodes:v.nodes.slice(0,12).map(n=>n.target.join(' '))}))));
 assert.equal(blocking.length,0,'Critical/serious authenticated axe errors: '+role+' '+path);
 verify(role+' '+path+' loaded authenticated role view',await page.locator(locator||'body').isVisible());
 // Focus test uses actual keyboard focus, not CSS presence alone.
 const candidates=page.locator('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled])');
 if(await candidates.count()){
  await page.keyboard.press('Tab');
  verify('keyboard focus exists '+role+' '+path,await page.evaluate(()=>document.activeElement!==document.body));
 }
}
(async()=>{
 const [customer,owner,vet,reception,admin]=await Promise.all(['customer','owner','vet','reception','admin'].map(createUser));
 const now=new Date().toISOString();
 const clinics=await req('/rest/v1/clinics?select=*','POST',[{name:'Synthetic A11y Clinic',doctor_details:'Synthetic QA',address:'Synthetic Road',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.0759,longitude:72.8777,consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'Synthetic Vet',registration_number:'QA-NOT-REAL',registration_authority:'Disposable QA',identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true}],service);
 assert.ok(clinics.ok&&clinics.data?.length===1,'clinic fixture');
 const clinic=clinics.data[0];
 const grants=await Promise.all([
 req('/rest/v1/vetnow_staff','POST',[{clinic_id:clinic.id,user_id:owner.id,professional_role:'clinic_owner'},{clinic_id:clinic.id,user_id:vet.id,professional_role:'veterinarian'},{clinic_id:clinic.id,user_id:reception.id,professional_role:'receptionist'}],service),
 req('/rest/v1/admin_users','POST',{user_id:admin.id},service),
 req('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic owned animal',species:'Dog'},customer.token)
 ]);
 for(const g of grants)assert.ok(g.ok,'local role and animal fixtures');
 // Genuine server-signed AAL2 session from real disposable GoTrue TOTP challenge.
 // A separate fresh password grant avoids using a stale access token after
 // clinic/role fixture provisioning and proves the current account identity.
 const freshAdmin=await req('/auth/v1/token?grant_type=password','POST',
  {email:admin.email,password:admin.password});
 assert.ok(freshAdmin.ok&&freshAdmin.data?.access_token&&freshAdmin.data?.refresh_token,
  'fresh GoTrue administrator password login required before TOTP');
 admin.token=freshAdmin.data.access_token;
 admin.session=freshAdmin.data;
 // The app must independently check current identity, admin role, and MFA AAL2.
 await upgradeToAal2(admin,anon);
 admin.session={...admin.session,access_token:admin.token,refresh_token:admin.refreshToken};
 const aal=JSON.parse(Buffer.from(admin.token.split('.')[1],'base64url').toString('utf8')).aal;
 assert.equal(aal,'aal2','genuine GoTrue AAL2 required for admin accessibility');
 const browser=await chromium.launch({headless:true});
 try{
  for(const viewport of [{width:320,height:740},{width:360,height:780},{width:390,height:844},{width:430,height:932},{width:768,height:1024},{width:1440,height:900}]){
   for(const [role,who] of [['customer',customer],['owner',owner],['vet',vet],['reception',reception],['admin',admin]]){
    const {page,context}=await browserContext(browser,who,viewport);
    try{
     if(role==='customer'){
      await scan(page,role,'/account.html','#account');
      await scan(page,role,'/animal-health-id.html','#rescueWorkspace');
      await scan(page,role,'/health-guide.html','#guidedStart');
      await scan(page,role,'/appointment-qr.html','#panel');
      await scan(page,role,'/medical-timeline.html','#panel');
      await scan(page,role,'/queue-status.html','#panel');
      await scan(page,role,'/pro.html','#denied');
     }else if(role==='owner'||role==='vet'){
      await scan(page,role,'/pro.html','#portal');
      await scan(page,role,'/professional-reception.html?clinic='+clinic.id,'#panel');
      if(role==='vet')await scan(page,role,'/professional-medical-shares.html','#panel');
      if(role==='owner'||role==='vet')await scan(page,role,'/professional-queue.html','#panel');
     }else if(role==='reception'){
      await scan(page,role,'/professional-reception.html?clinic='+clinic.id,'#panel');
      await scan(page,role,'/pro.html','#portal');
      await scan(page,role,'/professional-queue.html','#panel');
     }else{
      await scan(page,role,'/admin.html','#panel');
      await scan(page,role,'/pro.html','#portal');
     }
     verify('no authenticated horizontal overflow '+role+' '+viewport.width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
    }finally{await context.close()}
   }
  }
 }finally{await browser.close()}
 verify('zero production Supabase requests',productionCalls===0);
 console.log('FEATURE19 AUTHENTICATED AXE '+scans+' SCANS '+checks+' CHECKS PASSED (real isolated JWTs; simulated viewports)');
})().catch(e=>{console.error('FAIL authenticated axe '+String(e.message||e).replace(/[a-z0-9_-]{48,}/gi,'[REDACTED]'));process.exitCode=1});
