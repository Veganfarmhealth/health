/* B-18: real local Auth + server-assigned roles + responsive two-option login and Pro routing. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {chromium,webkit}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',site='http://127.0.0.1:4173',host='https://fkktmbffvwyhgcbppwtv.supabase.co';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('B-18 QA refuses hosted Supabase');
const engine=process.env.QA_BROWSER==='webkit'?webkit:chromium;
let passed=0;function pass(label,ok){assert.ok(ok,label);passed++;console.log('PASS B18 '+label);}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;const raw=await r.text();try{data=JSON.parse(raw)}catch{data=raw}return{ok:r.ok,status:r.status,data};
}
async function user(label){
 const email='b18-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const created=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(created.ok&&created.data.id,'Create synthetic '+label);
 const signed=await api('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(signed.ok&&signed.data.access_token,'Sign in synthetic '+label);
 return{id:created.data.id,email,password,session:signed.data,token:signed.data.access_token};
}
async function contextFor(browser,person){
 const ctx=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 await ctx.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin===site&&u.pathname.endsWith('.html')){
   // Use Node's independent localhost fetch rather than a Playwright APIResponse.
   // A page navigation can dispose route.fetch() responses while their body is read.
   const response=await fetch(u.href);
   let body=await response.text();
   body=body.replaceAll(host,base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
   return route.fulfill({status:response.status,body,headers:{'content-type':response.headers.get('content-type')||'text/html'}});
  }
  if(u.origin===host)return route.continue({url:route.request().url().replace(host,base)});
  return route.continue();
 });
 await grantLoopbackAccess(ctx,site);
 const page=await ctx.newPage();
 await page.goto(site+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,email,password})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  // Authenticate in the actual browser and persist using the application's
  // default per-project storage key. No injected JWTs or synthetic sessions.
  const db=createClient(base,anon,{auth:{flowType:'pkce',persistSession:true,autoRefreshToken:false}});
  const {data,error}=await db.auth.signInWithPassword({email,password});
  if(error||!data?.session?.access_token)throw Error('Browser GoTrue password authentication failed');
  const identity=await db.auth.getUser();
  if(identity.error||identity.data?.user?.email!==email)throw Error('Browser GoTrue identity verification failed');
  const restored=createClient(base,anon,{auth:{flowType:'pkce',persistSession:true,autoRefreshToken:false}});
  const persisted=await restored.auth.getSession();
  if(persisted.error||persisted.data?.session?.user?.email!==email)
   throw Error('Genuine browser Auth session was not persisted');
 },{base,anon,email:person.email,password:person.password});

 return{ctx,page};
}
async function openPro(browser,person){
 const pair=await contextFor(browser,person);
 await pair.page.goto(site+'/pro.html',{waitUntil:'domcontentloaded'});
 return pair;
}
(async()=>{
 const [owner,manager,doctor,reception,customer]=await Promise.all(['owner','administrator','doctor','reception','customer'].map(user));
 const verifiedAt=new Date().toISOString();
 const clinic=(name)=>({name,doctor_details:'Synthetic B-18 clinic fixture',address:'Synthetic QA Road',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.076,longitude:72.877,consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'Synthetic QA Veterinarian',registration_number:'QA-NOT-REAL',registration_authority:'B-18 test only',identity_checked_at:verifiedAt,registration_checked_at:verifiedAt,qualifications_checked_at:verifiedAt,clinic_checked_at:verifiedAt,verification_status:'approved',active:true,published:true});
 const clinics=await api('/rest/v1/clinics?select=id,name','POST',[clinic('B18 Clinic Alpha'),clinic('B18 Clinic Beta')],service);
 assert.ok(clinics.ok&&clinics.data.length===2,'Create two isolated verified synthetic clinics');
 const [a,b]=clinics.data;
 const memberships=await api('/rest/v1/vetnow_staff','POST',[
  {clinic_id:a.id,user_id:owner.id,professional_role:'clinic_owner'},
  {clinic_id:b.id,user_id:manager.id,professional_role:'clinic_administrator'},
  {clinic_id:a.id,user_id:doctor.id,professional_role:'veterinarian'},
  {clinic_id:b.id,user_id:doctor.id,professional_role:'veterinarian'},
  {clinic_id:a.id,user_id:reception.id,professional_role:'receptionist'}
 ],service);
 assert.ok(memberships.ok&&memberships.data.length===5,'Assign server-controlled roles and two clinic memberships');
 const ownerInvite=await api('/rest/v1/rpc/issue_clinic_receptionist_invitation','POST',{p_clinic:a.id,p_user:customer.id},owner.token);
 pass('clinic owner can issue only a pending receptionist invitation',ownerInvite.ok&&typeof ownerInvite.data==='string');
 const adminInvite=await api('/rest/v1/rpc/issue_clinic_receptionist_invitation','POST',{p_clinic:b.id,p_user:reception.id},manager.token);
 pass('clinic administrator can issue a receptionist invitation for an assigned clinic',adminInvite.ok&&typeof adminInvite.data==='string');
 const notYetMember=await api('/rest/v1/vetnow_staff?select=user_id&clinic_id=eq.'+a.id+'&user_id=eq.'+customer.id,'GET',undefined,service);
 pass('invitation does not grant clinic membership before recipient acceptance',notYetMember.ok&&notYetMember.data.length===0);
 const receptionistInvite=await api('/rest/v1/rpc/issue_clinic_receptionist_invitation','POST',{p_clinic:a.id,p_user:customer.id},reception.token);
 pass('receptionist cannot issue staff invitations',!receptionistInvite.ok);
 const doctorInvite=await api('/rest/v1/rpc/issue_clinic_receptionist_invitation','POST',{p_clinic:a.id,p_user:customer.id},doctor.token);
 pass('veterinarian cannot issue staff invitations',!doctorInvite.ok);
 const customerInvite=await api('/rest/v1/rpc/issue_clinic_receptionist_invitation','POST',{p_clinic:a.id,p_user:reception.id},customer.token);
 pass('unassigned customer cannot issue staff invitations',!customerInvite.ok);
 const browser=await engine.launch();
 try{
  const chooser=await browser.newPage({viewport:{width:390,height:844}});
  await chooser.goto(site+'/login.html',{waitUntil:'domcontentloaded'});
  pass('login chooser has an accessible page title',await chooser.locator('h1#pageTitle').innerText()==='How would you like to continue?');
  pass('login chooser exposes exactly two primary selectable options',await chooser.locator('a.option').count()===2);
  pass('customer option routes to existing customer Auth workflow',await chooser.locator('#customerOption').getAttribute('href')==='account.html');
  pass('professional option routes to existing professional Auth workflow',await chooser.locator('#professionalOption').getAttribute('href')==='pro.html');
  for(const width of [320,360,390,430,768,1440]){
   await chooser.setViewportSize({width,height:900});
   pass('two-option login has no horizontal overflow at '+width+'px',await chooser.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await chooser.close();

  let customerPage=await contextFor(browser,customer);
  try{
   await customerPage.page.goto(site+'/account.html',{waitUntil:'domcontentloaded'});
   await customerPage.page.locator('#account').waitFor({state:'visible',timeout:30000});
   pass('authenticated customer is routed into the existing customer dashboard',await customerPage.page.locator('#login').isHidden());
   pass('customer dashboard links to Animal Health ID and Trust Passport',await customerPage.page.locator('a[href="animal-health-id.html"]').count()===1);
   pass('customer dashboard exposes provider network and emergency assistance',await customerPage.page.locator('a[href="healthcare-network.html"]').count()===1&&await customerPage.page.locator('a[href="emergency.html"]').count()>=1);
   await customerPage.page.locator('#logout').click();
   await customerPage.page.locator('#login').waitFor({state:'visible',timeout:20000});
   pass('customer logout returns to sign-in and clears private dashboard view',await customerPage.page.locator('#account').isHidden());
  }finally{await customerPage.ctx.close();}

  let p=await openPro(browser,doctor);
  try{
   await p.page.locator('#portal').waitFor({state:'visible',timeout:30000});
   pass('verified veterinarian is routed to Doctor dashboard',await p.page.locator('#professionalHeading').innerText()==='Doctor dashboard');
   pass('multi-clinic veterinarian can select both assigned clinics',await p.page.locator('#clinic option').count()===2);
   pass('doctor dashboard hides administrator team and pricing controls',await p.page.locator('#navTeam').isHidden()&&await p.page.locator('#navPrice').isHidden());
   pass('doctor dashboard exposes schedule and clinical modules',await p.page.locator('#navDoctorSchedule').isVisible()&&await p.page.locator('#navClinicalRecords').isVisible());
   await p.page.locator('#clinic').selectOption(b.id);
   await p.page.waitForFunction(id=>document.querySelector('#clinic')?.value===id,b.id);
   pass('clinic switcher changes only to an assigned clinic',await p.page.locator('#clinic').inputValue()===b.id);
  }finally{await p.ctx.close();}

  p=await openPro(browser,reception);
  try{
   await p.page.locator('#portal').waitFor({state:'visible',timeout:30000});
   pass('receptionist is routed to Reception dashboard',await p.page.locator('#professionalHeading').innerText()==='Reception dashboard');
   pass('receptionist receives reception and queue tools',await p.page.locator('#navReception').isVisible()&&await p.page.locator('#navQueue').isVisible());
   pass('receptionist does not receive team, pricing or clinical-record controls',await p.page.locator('#navTeam').isHidden()&&await p.page.locator('#navPrice').isHidden()&&await p.page.locator('#navClinicalRecords').isHidden()&&await p.page.locator('#doctorScanTile').isHidden());
   await p.page.goto(site+'/pricing-admin.html?clinic='+a.id,{waitUntil:'domcontentloaded'});
   await p.page.waitForFunction(()=>/does not authorize pricing edits|not authorized|No assigned clinic/i.test(document.querySelector('#status')?.textContent||''),{timeout:20000}).catch(()=>{});
   pass('direct pricing-admin URL does not grant receptionist publication controls',await p.page.locator('#adminPanel').count()===1&&await p.page.locator('#adminPanel').isHidden());
   await p.page.goto(site+'/professional-team.html?clinic='+a.id,{waitUntil:'domcontentloaded'});
   await p.page.locator('#panel').waitFor({state:'visible',timeout:20000});
   pass('direct team URL does not grant receptionist staff-assignment controls',await p.page.locator('#assign').isHidden());
  }finally{await p.ctx.close();}

  p=await openPro(browser,owner);
  try{
   await p.page.locator('#portal').waitFor({state:'visible',timeout:30000});
   pass('clinic owner receives Clinic owner dashboard',await p.page.locator('#professionalHeading').innerText()==='Clinic owner dashboard');
   pass('clinic owner receives authorized team and pricing navigation',await p.page.locator('#navTeam').isVisible()&&await p.page.locator('#navPrice').isVisible());
  }finally{await p.ctx.close();}

  p=await openPro(browser,manager);
  try{
   await p.page.locator('#portal').waitFor({state:'visible',timeout:30000});
   pass('clinic administrator receives Clinic administrator dashboard',await p.page.locator('#professionalHeading').innerText()==='Clinic administrator dashboard');
   pass('clinic administrator receives scoped team and pricing tools',await p.page.locator('#navTeam').isVisible()&&await p.page.locator('#navPrice').isVisible());
   await p.page.goto(site+'/professional-team.html?clinic='+a.id,{waitUntil:'domcontentloaded'});
   await p.page.waitForFunction(()=>document.body.innerText.includes('Requested clinic not authorized.'));
   pass('clinic administrator is denied cross-clinic team access',await p.page.locator('#panel').isHidden());
   await p.page.goto(site+'/professional-team.html?clinic='+b.id,{waitUntil:'domcontentloaded'});
   await p.page.locator('#panel').waitFor({state:'visible',timeout:20000});
   pass('clinic administrator receives team invitation form with receptionist-only role scope',await p.page.locator('#assign').isVisible()&&await p.page.locator('#role option').count()===1&&await p.page.locator('#role').inputValue()==='receptionist');
  }finally{await p.ctx.close();}

  // The earlier customer dashboard journey signs out and invalidates its
  // refresh token. Reauthenticate through real disposable GoTrue rather than
  // reusing the revoked session for this independent negative role test.
  const customerAgain=await api('/auth/v1/token?grant_type=password','POST',
   {email:customer.email,password:customer.password});
  assert.ok(customerAgain.ok&&customerAgain.data.access_token&&customerAgain.data.refresh_token,
   'Customer must obtain a fresh real session after logout');
  customer.session=customerAgain.data;
  p=await openPro(browser,customer);
  try{
   await p.page.locator('#denied').waitFor({state:'visible',timeout:30000});
   pass('customer without clinic membership is denied professional dashboard',await p.page.locator('#portal').isHidden());
  }finally{await p.ctx.close();}
 }finally{
  // Drain/remove outstanding network routes before closing WebKit. A page may
  // navigate while a route.fetch callback is still awaiting its response.
  await Promise.all(browser.contexts().map(ctx=>ctx.unrouteAll({behavior:'ignoreErrors'})));
  await browser.close();
 }
 console.log('B18 LOGIN ROLE ASSERTIONS '+passed+' PASSED ('+(process.env.QA_BROWSER||'chromium')+')');
})().catch(error=>{console.error('FAIL B18 '+String(error.stack||error));process.exitCode=1;});
