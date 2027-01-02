/* Feature 10: genuine local GoTrue + RLS and authenticated browser onboarding.
 * Synthetic registrations and accounts only, never real veterinary verification.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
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
 return{id:created.data.id,token:signed.data.access_token,session:signed.data,email,password};
}
async function pageFor(browser,who,path,width=390){
 const ctx=await browser.newContext({viewport:{width,height:844},acceptDownloads:true,reducedMotion:'reduce'});
 await grantLoopbackAccess(ctx,site);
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
 await page.evaluate(async({base,anon,email,password,id})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const client=createClient(base,anon);
  const r=await client.auth.signInWithPassword({email,password});
  if(r.error||!r.data.session)throw Error('Genuine browser password Auth failed: '+(r.error?.code||r.error?.name||'no-session'));
  const verified=await client.auth.getUser();
  if(verified.error||verified.data.user?.id!==id)throw Error('Genuine browser identity verification failed');
 },{base,anon,email:who.email,password:who.password,id:who.id});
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

 const verifiedAt=new Date().toISOString();
 const verifiedClinic=await api('/rest/v1/clinics?select=*','POST',{
  name:input.clinic_name,doctor_details:'Synthetic reviewer QA',address:'Synthetic QA address',
  city:input.city,state:input.state,pin_code:input.pin_code,phone:'0000000000',
  latitude:19.076,longitude:72.878,consultation_fee_paise:0,
  services:['consultation'],species:['Dog'],
  doctor_name:input.professional_name,registration_number:input.registration_number,
  registration_authority:input.registration_authority,qualifications:'Synthetic credentials for local testing',
  identity_checked_at:verifiedAt,registration_checked_at:verifiedAt,
  qualifications_checked_at:verifiedAt,clinic_checked_at:verifiedAt,
  verification_status:'approved',active:true,published:true
 },service);
 assert.ok(verifiedClinic.ok&&verifiedClinic.data?.length===1,'Disposable verified clinic fixture');
 const clinicId=verifiedClinic.data[0].id;
 const activationArgs={p_application_id:id,p_clinic_id:clinicId};
 pass('nonadministrator cannot issue verified professional invitation',
  !(await rpc('issue_reviewed_professional_invitation',activationArgs,applicant.token)).ok);
 pass('unapproved correction application cannot issue professional invitation',
  !(await rpc('issue_reviewed_professional_invitation',{...activationArgs,p_application_id:correctionId},admin.token)).ok);
 const wrongClinic=await api('/rest/v1/clinics?select=*','POST',{
  name:'QA UNRELATED VERIFIED CLINIC',doctor_details:'Unrelated synthetic identity',
  address:'Synthetic QA address',city:input.city,state:input.state,pin_code:input.pin_code,
  phone:'0000000000',latitude:19.076,longitude:72.878,consultation_fee_paise:0,
  services:['consultation'],species:['Dog'],doctor_name:'Other QA veterinarian',
  registration_number:'QA-DIFFERENT-NUMBER',registration_authority:'Synthetic Independent Council',
  qualifications:'Synthetic credentials for disposable testing',
  identity_checked_at:verifiedAt,registration_checked_at:verifiedAt,
  qualifications_checked_at:verifiedAt,clinic_checked_at:verifiedAt,
  verification_status:'approved',active:true,published:true
 },service);
 assert.ok(wrongClinic.ok&&wrongClinic.data?.[0]?.id,'Unrelated verified clinic fixture must exist');
 pass('reviewed registration cannot be assigned to unrelated clinic',
  !(await rpc('issue_reviewed_professional_invitation',{...activationArgs,p_clinic_id:wrongClinic.data[0].id},admin.token)).ok);
 // B-09 safety gate: a reviewed application is not an independently verified professional.
 const withoutStages=await rpc('issue_reviewed_professional_invitation',activationArgs,admin.token);
 pass('application approval alone cannot bypass four independent verification stages',!withoutStages.ok);
 const evidence='Synthetic disposable QA reviewer evidence reference 55555';
 for(const stage of ['identity','registration','qualifications','clinic']){
  const decision=await rpc('record_professional_verification_stage',{
   p_application:id,p_stage:stage,p_state:'verified',p_evidence:evidence,
   p_reason:'Independently reviewed synthetic '+stage+' evidence for this isolated candidate'
  },admin.token);
  pass('authorized independent reviewer records '+stage+' stage',decision.ok&&decision.data===true);
 }
 const stageSnapshot=await rpc('admin_professional_verification_stages',{p_application:id},admin.token);
 pass('four independent evidence-backed verification milestones recorded',
   stageSnapshot.ok&&stageSnapshot.data.length===4&&stageSnapshot.data.every(x=>x.state==='verified'));
 const invitationIssued=await rpc('issue_reviewed_professional_invitation',activationArgs,admin.token);
 pass('independent administrator issues verified application-bound invitation',
  invitationIssued.ok&&/^[0-9a-f-]{36}$/i.test(invitationIssued.data));
 const issuedRecord=await api('/rest/v1/professional_staff_invitations?select=onboarding_application_id,professional_role,user_id&id=eq.'+invitationIssued.data,
  'GET',undefined,admin.token);
 pass('invitation binds registration review, role and intended account',
  issuedRecord.ok&&issuedRecord.data?.[0]?.onboarding_application_id===id&&
  issuedRecord.data[0].user_id===applicant.id&&issuedRecord.data[0].professional_role==='veterinarian');
 pass('unaccepted invitation provides no professional clinic membership',
  (await api('/rest/v1/vetnow_staff?select=user_id&user_id=eq.'+applicant.id,'GET',undefined,service)).data?.length===0);
 pass('duplicate professional activation cannot create another active invitation',
  !(await rpc('issue_reviewed_professional_invitation',activationArgs,admin.token)).ok);
 pass('unrelated signed-in user cannot accept reviewed professional invitation',
  !(await rpc('accept_professional_invitation',{p_id:invitationIssued.data},visitor.token)).ok);
 const acceptedActivation=await rpc('accept_professional_invitation',{p_id:invitationIssued.data},applicant.token);
 pass('reviewed applicant accepts invitation using own confirmed account',
  acceptedActivation.ok&&acceptedActivation.data===true);
 const activatedMembership=await api('/rest/v1/vetnow_staff?select=clinic_id,professional_role&user_id=eq.'+applicant.id,
  'GET',undefined,service);
 pass('accepted verified role grants only matching clinic veterinarian role',
  activatedMembership.ok&&activatedMembership.data.length===1&&
  activatedMembership.data[0].clinic_id===clinicId&&activatedMembership.data[0].professional_role==='veterinarian');
 pass('accepted professional cannot replay invitation',
  !(await rpc('accept_professional_invitation',{p_id:invitationIssued.data},applicant.token)).ok);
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
    await pending.getByLabel('Independent review note (minimum 15 characters)').fill('Independent synthetic QA review, no real vet credentials verified');
    reviewPage.once('dialog',dialog=>dialog.accept());
    await pending.getByRole('button',{name:'Record independent approval'}).click();
    await reviewPage.getByText('Review recorded.',{exact:false}).waitFor({timeout:30000});
    pass('administrator browser records independent review without publishing',
     await pending.count()===0);
    await page.locator('#refresh').click();
    await page.getByText('QA Browser Clinic · approved',{exact:false}).waitFor({timeout:30000});
    pass('applicant browser retrieves approved decision through real RLS',
     (await page.locator('#history').innerText()).includes('Independent synthetic QA review'));
    const browserClinic=await api('/rest/v1/clinics?select=*','POST',{
     name:'QA Browser Clinic',doctor_details:'Synthetic browser veterinarian',
     address:'Synthetic verified browser clinic',city:'Mumbai',state:'Maharashtra',pin_code:'400001',
     phone:'0000000000',latitude:19.076,longitude:72.878,consultation_fee_paise:0,
     services:['consultation'],species:['Dog'],doctor_name:'Synthetic Browser Vet',
     registration_number:'SYNTHETIC-VET-NO-REG',registration_authority:'Synthetic Council for QA',
     qualifications:'Synthetic browser-only qualifications',
     identity_checked_at:verifiedAt,registration_checked_at:verifiedAt,
     qualifications_checked_at:verifiedAt,clinic_checked_at:verifiedAt,
     verification_status:'approved',active:true,published:true
    },service);
    assert.ok(browserClinic.ok&&browserClinic.data?.length===1,'Browser activation verified-clinic fixture');
    await reviewPage.locator('#refresh').click();
    const approvedCard=reviewPage.locator('#approved article').filter({hasText:'QA Browser Clinic'});
    await approvedCard.getByRole('button',{name:'Send verified professional invitation'}).waitFor({timeout:30000});
    pass('administrator browser shows verified applicant-to-clinic activation',
     await approvedCard.getByText('SYNTHETIC-VET-NO-REG',{exact:false}).isVisible());
    // Approval alone cannot activate a veterinarian. Complete the four
    // independent, evidence-backed reviews in the real authenticated browser.
    for(const stage of ['identity','registration','qualifications','clinic']){
     const stageCard=approvedCard.locator('[data-verification-stage="'+stage+'"]');
     await stageCard.locator('select').waitFor({state:'visible',timeout:30000});
     await stageCard.locator('select').selectOption('verified');
     await stageCard.locator('input').fill('Synthetic browser QA evidence for '+stage+'; no actual veterinary validation');
     await stageCard.locator('textarea').fill('Independent synthetic '+stage+' verification in the disposable local environment only');
     reviewPage.once('dialog',dialog=>dialog.accept());
     await stageCard.getByRole('button',{name:'Record independent stage decision'}).click();
     await stageCard.getByText('Current review status: verified',{exact:true}).waitFor({timeout:30000});
     pass('administrator browser independently records '+stage+' verification',true);
    }

    reviewPage.once('dialog',dialog=>dialog.accept());
    await approvedCard.getByRole('button',{name:'Send verified professional invitation'}).click();
    await reviewPage.getByText('Account-bound professional invitation sent.',{exact:false}).waitFor({timeout:30000});
    const browserInvite=await api('/rest/v1/professional_staff_invitations?select=id,onboarding_application_id,accepted_at&user_id=eq.'+browserApplicant.id,
      'GET',undefined,browserApplicant.token);
    pass('browser-issued activation is visible privately only to intended applicant',
     browserInvite.ok&&browserInvite.data.length===1&&browserInvite.data[0].onboarding_application_id);
    pass('browser-issued invitation does not grant immediate professional role',
     (await api('/rest/v1/vetnow_staff?select=user_id&user_id=eq.'+browserApplicant.id,'GET',undefined,service)).data?.length===0);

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
