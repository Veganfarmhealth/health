/* Feature 10: genuine local GoTrue + RLS and authenticated browser onboarding.
 * Synthetic registrations and accounts only, never real veterinary verification.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
const base='http://127.0.0.1:54321',site='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Refusing hosted QA target');
let count=0;
function pass(label,ok){assert.ok(ok,label);count++;console.log('PASS onboarding '+label)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',
  ...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;try{data=await r.json()}catch{}return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>api('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){
 const email='onboarding-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const created=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(created.ok&&created.data?.id);
 const signed=await api('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(signed.ok&&signed.data?.access_token);
 return{id:created.data.id,token:signed.data.access_token,session:signed.data};
}
async function pageFor(browser,who,path,width=390){
 const ctx=await browser.newContext({viewport:{width,height:844},acceptDownloads:true,reducedMotion:'reduce'});
 await ctx.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',r=>r.abort());
 await ctx.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==site||!u.pathname.endsWith('.html'))return route.continue();
  const response=await route.fetch();
  const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:'text/html'});
 });
 const page=await ctx.newPage();
 await page.goto(site+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,session})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
  const db=createClient(base,anon);
  const r=await db.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
  if(r.error||!r.data.session)throw Error('Genuine browser SDK session failed');
 },{base,anon,session:who.session});
 await page.goto(site+'/'+path,{waitUntil:'domcontentloaded'});
 return{ctx,page};
}
(async()=>{
 const [applicant,visitor,admin,browserApplicant]=await Promise.all(['owner','visitor','admin','browser'].map(user));
 const role=await api('/rest/v1/admin_users','POST',{user_id:admin.id},service);
 assert.ok(role.ok,'Synthetic reviewer role');
 const input={applicant_id:applicant.id,requested_role:'veterinarian',professional_name:'Synthetic QA Veterinarian',
  registration_number:'QA-NO-REAL-REG-123',registration_authority:'QA Placeholder Council',
  clinic_name:'QA Registration Clinic',city:'Mumbai',state:'Maharashtra',pin_code:'400001'};
 const endpoint='/rest/v1/professional_onboarding_applications?select=*';
 pass('anonymous cannot submit professional onboarding',!(await api(endpoint,'POST',input,anon)).ok);
 pass('unauthorized account cannot impersonate another applicant',
  !(await api(endpoint,'POST',input,visitor.token)).ok);
 const created=await api(endpoint,'POST',input,applicant.token);
 pass('signed-in applicant submits genuine private onboarding form',
  created.ok&&created.data?.length===1&&created.data[0].status==='pending');
 const id=created.data[0].id;
 pass('duplicate pending onboarding request rejected',!(await api(endpoint,'POST',input,applicant.token)).ok);
 const hidden=await api(endpoint,'GET',undefined,visitor.token);
 pass('other signed-in account cannot enumerate applicant identity or registration',
  hidden.ok&&hidden.data.length===0);
 const anonRead=await api(endpoint,'GET',undefined,anon);
 pass('anonymous cannot list private professional applications',!anonRead.ok||anonRead.data?.length===0);
 const selfDecision=await rpc('review_professional_onboarding',
  {p_application_id:id,p_decision:'approved',p_review_note:'This should never be authorized'},applicant.token);
 pass('applicant cannot approve their own professional request',!selfDecision.ok);
 const outsiderDecision=await rpc('review_professional_onboarding',
  {p_application_id:id,p_decision:'approved',p_review_note:'Unauthorised review is disallowed'},visitor.token);
 pass('unassigned account cannot review applications',!outsiderDecision.ok);
 const adminQueue=await api(endpoint+'&status=eq.pending','GET',undefined,admin.token);
 pass('actual platform administrator can privately review pending application',
  adminQueue.ok&&adminQueue.data.some(x=>x.id===id));
 const tooShort=await rpc('review_professional_onboarding',
  {p_application_id:id,p_decision:'approved',p_review_note:'ok'},admin.token);
 pass('administrator must supply substantive review note',!tooShort.ok);
 const wrongAction=await rpc('review_professional_onboarding',
  {p_application_id:id,p_decision:'publish',p_review_note:'Unsupported status must not pass'},admin.token);
 pass('reviewer cannot request an unauthorized role or publication action',!wrongAction.ok);
 const approved=await rpc('review_professional_onboarding',
  {p_application_id:id,p_decision:'approved',p_review_note:'Synthetic QA review only, not veterinary verification'},admin.token);
 pass('independent platform administrator records reviewed decision',approved.ok&&approved.data===true);
 const decided=await api(endpoint,'GET',undefined,applicant.token);
 pass('applicant privately sees administrator decision and review note',
  decided.ok&&decided.data.length===1&&decided.data[0].status==='approved'
  &&decided.data[0].review_note.includes('Synthetic QA review'));
 const reReview=await rpc('review_professional_onboarding',
  {p_application_id:id,p_decision:'rejected',p_review_note:'Must not overwrite a prior final decision'},admin.token);
 pass('admin cannot silently overwrite final decision',!reReview.ok);
 const directUpdate=await api('/rest/v1/professional_onboarding_applications?id=eq.'+id,
  'PATCH',{status:'approved',reviewed_by:applicant.id},applicant.token);
 pass('applicant cannot forge application review metadata',!directUpdate.ok);
 const correctionInput={...input,applicant_id:visitor.id,registration_number:'QA-CORRECTION-ONLY'};
 const correction=await api(endpoint,'POST',correctionInput,visitor.token);
 pass('separate applicant can submit for correction review',correction.ok);
 const correctionId=correction.data[0].id;
 const correctionResult=await rpc('review_professional_onboarding',{p_application_id:correctionId,p_decision:'correction_required',p_review_note:'Synthetic QA: correct registration authority'},admin.token);
 pass('independent administrator can request correction',correctionResult.ok&&correctionResult.data===true);
 const corrected=await api(endpoint,'POST',{...correctionInput,registration_authority:'Corrected synthetic authority'},visitor.token);
 pass('correction permits a new pending submission',corrected.ok&&corrected.data[0].status==='pending');
 const prior=await api(endpoint+'&id=eq.'+correctionId,'GET',undefined,visitor.token);
 pass('original correction decision remains in private history',prior.ok&&prior.data[0].status==='correction_required');
 const noClinicGrant=await api('/rest/v1/vetnow_staff?select=clinic_id&user_id=eq.'+applicant.id,
  'GET',undefined,service);
 pass('application approval creates no professional clinic membership',noClinicGrant.ok&&noClinicGrant.data.length===0);
 const browser=await chromium.launch();
 try{
  const applicantBrowser=await pageFor(browser,browserApplicant,'professional-onboarding.html');
  try{
   const page=applicantBrowser.page;
   await page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   pass('mobile applicant sees complete private onboarding form',
    await page.locator('#form').isVisible()&&await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   await page.locator('#name').fill('Synthetic Browser Vet');
   await page.locator('#registration').fill('SYNTHETIC-VET-NO-REG');
   await page.locator('#authority').fill('Synthetic Council for QA');
   await page.locator('#clinicName').fill('QA Browser Clinic');
   await page.locator('#city').fill('Mumbai');
   await page.locator('#state').fill('Maharashtra');
   await page.locator('#pin').fill('400001');
   await page.locator('#submit').click();
   await page.getByText('Application submitted for independent review.',{exact:false}).waitFor({timeout:30000});
   pass('authenticated mobile application UI persists genuine pending form',
    await page.getByText('QA Browser Clinic · pending',{exact:false}).isVisible()
    &&await page.locator('#submit').isDisabled());
   const adminBrowser=await pageFor(browser,admin,'admin-professional-applications.html',1280);
   try{
    const reviewPage=adminBrowser.page;
    await reviewPage.locator('#workspace').waitFor({state:'visible',timeout:30000});
    const pending=reviewPage.locator('#requests article').filter({hasText:'QA Browser Clinic'});
    await pending.waitFor({state:'visible',timeout:30000});
    pass('verified administrator has genuine pending browser review workspace',
     await pending.getByText('SYNTHETIC-VET-NO-REG').isVisible());
    await pending.locator('textarea').fill('Independent synthetic QA review, no real vet credentials verified');
    reviewPage.once('dialog',dialog=>dialog.accept());
    await pending.getByRole('button',{name:'Record independent approval'}).click();
    await reviewPage.getByText('Review recorded.',{exact:false}).waitFor({timeout:30000});
    pass('administrator browser records independent review without publishing',
     await pending.count()===0);
    await page.locator('#refresh').click();
    await page.getByText('QA Browser Clinic · approved',{exact:false}).waitFor({timeout:30000});
    pass('applicant browser retrieves approved decision through real RLS',
     (await page.locator('#history').innerText()).includes('Independent synthetic QA review'));
   }finally{await adminBrowser.ctx.close()}
   const denied=await pageFor(browser,visitor,'admin-professional-applications.html');
   try{
    await denied.page.getByText('Platform administrator access required.',{exact:false}).waitFor({timeout:30000});
    pass('ordinary signed-in user cannot open admin review workspace',
     await denied.page.locator('#workspace').isHidden());
   }finally{await denied.ctx.close()}
  }finally{await applicantBrowser.ctx.close()}
 }finally{await browser.close()}
 console.log('FEATURE10 PROFESSIONAL ONBOARDING AUTH/BROWSER TOTAL '+count+' PASSED; synthetic local accounts, no professional credentials certified');
})().catch(error=>{console.error('FAIL professional onboarding QA '+String(error.stack||error).replace(/[0-9a-f]{48,}/ig,'[REDACTED]'));process.exitCode=1});
