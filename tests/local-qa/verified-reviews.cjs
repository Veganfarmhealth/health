/* Real disposable local Auth/RLS and Chromium verification for consultation reviews.
 * Appointments are authentically booked; completed status is simulated only in
 * isolated QA via psql time fixture, never real medical treatment records.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',site='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Refusing any hosted database target');
let count=0;
function pass(name,ok){assert.ok(ok,name);count++;console.log('PASS verified reviews '+name)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>api('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){
 const email='review-'+label+'-'+randomUUID()+'@example.com',password=randomUUID()+randomUUID();
 const made=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(made.ok&&made.data?.id,'Genuine disposable user '+label);
 const signed=await api('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(signed.ok&&signed.data?.access_token,'GoTrue local session '+label);
 return{id:made.data.id,token:signed.data.access_token,session:signed.data,email,password};
}
async function browse(browser,who,path,width=390){
 const ctx=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'});
 await grantLoopbackAccess(ctx,site);
 await ctx.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',r=>r.abort());
 await ctx.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==site||!url.pathname.endsWith('.html'))return route.continue();
  const resp=await route.fetch(),body=(await resp.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response:resp,body,contentType:'text/html'});
 });
 const page=await ctx.newPage();
 if(who){
  await page.goto(site+'/emergency.html',{waitUntil:'domcontentloaded'});
  const login=await page.evaluate(async({base,anon,email,password,id})=>{
   const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
   const db=createClient(base,anon);
   const signed=await db.auth.signInWithPassword({email,password});
   if(signed.error||!signed.data.session)return {ok:false,reason:signed.error?.name||'no-session',code:signed.error?.code||'unknown'};
   const verified=await db.auth.getUser();
   return {ok:!verified.error&&verified.data.user?.id===id,reason:verified.error?.name||'identity-mismatch',code:verified.error?.code||'unknown'};
  },{base,anon,email:who.email,password:who.password,id:who.id});
  if(!login.ok){
   console.error('VERIFIED REVIEWS AUTH '+JSON.stringify({reason:login.reason,code:login.code}));
   throw Error('Genuine local reviews browser password Auth failed');
  }
 }
 await page.goto(site+'/'+path,{waitUntil:'domcontentloaded'});
 return{ctx,page};
}
function completedFixture(id){
 assert.match(id,/^[0-9a-f-]{36}$/i,'Fixture must use actual generated UUID');
 execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres','-c',
  "set session_replication_role='replica'; update public.appointment_requests set status='completed',requested_at=now()-interval '2 days' where id='"+id+"'; set session_replication_role='origin';"
 ],{env:{...process.env,PGPASSWORD:'postgres'},stdio:'pipe'});
}
(async()=>{
 const [author,other,admin,vet,foreignVet]=await Promise.all(['author','other','admin','vet','foreignVet'].map(user));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok,'Genuine disposable administrator role');
 const today=new Date().toISOString();
 const fixture=name=>({
  name,doctor_details:'Synthetic reviewed clinic',address:'QA clinic location',
  city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
  latitude:19.076,longitude:72.878,consultation_fee_paise:0,
  services:['consultation'],species:['Dog'],doctor_name:'Synthetic veterinarian',
  registration_number:'QA-SYNTH-REG',registration_authority:'QA Synthetic Council',
  qualifications:'Only synthetic QA credentials',
  identity_checked_at:today,registration_checked_at:today,qualifications_checked_at:today,
  clinic_checked_at:today,verification_status:'approved',active:true,published:true
 });
 const clinics=await api('/rest/v1/clinics?select=*','POST',[fixture('Synthetic Review Clinic'),fixture('Synthetic Foreign Review Clinic')],service);
 assert.ok(clinics.ok&&clinics.data?.length===2,'Synthetic verified clinics');
 const [home,foreign]=clinics.data;
 assert.ok((await api('/rest/v1/vetnow_staff','POST',[
  {clinic_id:home.id,user_id:vet.id,professional_role:'veterinarian'},
  {clinic_id:foreign.id,user_id:foreignVet.id,professional_role:'veterinarian'}],service)).ok,'Synthetic veterinarian affiliations');
 const start=new Date(Date.now()+72*3600000).toISOString(),end=new Date(Date.now()+72.5*3600000).toISOString();
 const slot=await api('/rest/v1/vetnow_slots?select=*','POST',{clinic_id:home.id,starts_at:start,ends_at:end,capacity:5,is_open:true},service);
 assert.ok(slot.ok&&slot.data?.[0]?.id,'Genuine local slot');
 async function bookAndComplete(){
  const booked=await api('/rest/v1/appointment_requests?select=*','POST',{
   user_id:author.id,clinic_id:home.id,animal_name:'Synthetic review dog',reason:'Local synthetic completed-consultation scenario',
   slot_id:slot.data[0].id,requested_at:start},author.token);
  assert.ok(booked.ok&&booked.data?.[0]?.id,'Authentic appointment reservation');
  completedFixture(booked.data[0].id);
  return booked.data[0].id;
 }
 const appointment=await bookAndComplete();
 const input={appointment_id:appointment,clinic_id:home.id,author_id:author.id,rating:5,feedback:'The verified clinic explained the consultation clearly and respectfully.'};
 const endpoint='/rest/v1/verified_consultation_reviews?select=*';
 pass('anonymous cannot forge consultation review',!(await api(endpoint,'POST',input,anon)).ok);
 pass('other customer cannot review an unrelated completed appointment',!(await api(endpoint,'POST',{...input,author_id:other.id},other.token)).ok);
 pass('author cannot review a fabricated appointment UUID',!(await api(endpoint,'POST',{...input,appointment_id:randomUUID()},author.token)).ok);
 const submitted=await api(endpoint,'POST',input,author.token);
 pass('real completed appointment permits exactly one pending review',
  submitted.ok&&submitted.data?.length===1&&submitted.data[0].review_status==='pending');
 const reviewId=submitted.data[0].id;
 pass('duplicate review for same consultation rejected',!(await api(endpoint,'POST',input,author.token)).ok);
 const privateAnon=await api(endpoint,'GET',undefined,anon);
 pass('unmoderated private review invisible to anonymous readers',!privateAnon.ok||privateAnon.data?.length===0);
 const privateOther=await api(endpoint,'GET',undefined,other.token);
 pass('another customer cannot read private appointment and reviewer details',privateOther.ok&&privateOther.data.length===0);
 const prePublic=await api('/rest/v1/public_consultation_reviews?select=*','GET',undefined,anon);
 pass('no unreviewed feedback enters public directory',prePublic.ok&&prePublic.data.length===0);
 pass('unassigned professional cannot moderate review',!(await rpc('moderate_verified_consultation_review',{p_review:reviewId,p_decision:'published',p_reason:'Unassigned provider cannot moderate'},vet.token)).ok);
 pass('review author cannot publish their own feedback',!(await rpc('moderate_verified_consultation_review',{p_review:reviewId,p_decision:'published',p_reason:'Self publication is not permitted'},author.token)).ok);
 const moderate=await rpc('moderate_verified_consultation_review',{p_review:reviewId,p_decision:'published',p_reason:'QA synthetic consultation feedback reviewed for privacy'},admin.token);
 pass('independent administrator can publish approved consultation feedback',moderate.ok&&moderate.data===true);
 const published=await api('/rest/v1/public_consultation_reviews?select=*','GET',undefined,anon);
 pass('public review contains only clinic feedback, rating and no private owner data',published.ok&&published.data.length===1&&published.data[0].rating===5&&!('author_id' in published.data[0])&&!('appointment_id' in published.data[0]));
 pass('foreign-clinic veterinarian cannot reply to review',
  !(await rpc('reply_to_verified_consultation_review',{p_review:reviewId,p_reply:'Unrelated professional response must be refused'},foreignVet.token)).ok);
 const reply=await rpc('reply_to_verified_consultation_review',{p_review:reviewId,p_reply:'Thank you for the factual feedback about your clinic visit.'},vet.token);
 pass('assigned verified veterinarian publishes a single public reply',reply.ok&&reply.data===true);
 pass('duplicate veterinarian reply denied',
  !(await rpc('reply_to_verified_consultation_review',{p_review:reviewId,p_reply:'Attempted duplicate response is denied'},vet.token)).ok);
 const replied=await api('/rest/v1/public_consultation_reviews?select=doctor_reply','GET',undefined,anon);
 pass('public response is copied without personal reviewer identity',replied.ok&&replied.data.length===1&&replied.data[0].doctor_reply.includes('factual feedback'));
 const top=await api('/rest/v1/verified_top_doctors?select=*','GET',undefined,anon);
 pass('single review is never presented as a Top Doctors ranking',top.ok&&top.data.length===0);
 const reported=await api('/rest/v1/verified_review_reports?select=*','POST',{
  review_id:reviewId,reporter_id:other.id,reason:'Potential privacy issue requiring independent moderation'},other.token);
 pass('signed-in user can report published review privately',reported.ok&&reported.data?.length===1);
 pass('duplicate report by the same user blocked',!(await api('/rest/v1/verified_review_reports?select=*','POST',{
  review_id:reviewId,reporter_id:other.id,reason:'Another report of identical review'},other.token)).ok);
 const flagged=await rpc('moderate_verified_consultation_review',{p_review:reviewId,p_decision:'flagged',p_reason:'Private moderator investigating user report'},admin.token);
 pass('administrator can flag and immediately unpublish reviewed feedback',flagged.ok&&flagged.data===true);
 const afterFlag=await api('/rest/v1/public_consultation_reviews?select=*','GET',undefined,anon);
 pass('flagged review immediately disappears from public directory',afterFlag.ok&&afterFlag.data.length===0);
 const again=await rpc('moderate_verified_consultation_review',{p_review:reviewId,p_decision:'published',p_reason:'Independent review confirms synthetic feedback is safe'},admin.token);
 pass('review can be independently reinstated after investigation',again.ok&&again.data===true);
 const privacyAudit=await api('/rest/v1/verified_review_audit?select=*','GET',undefined,other.token);
 pass('ordinary customer cannot enumerate private moderation audit',privacyAudit.ok&&privacyAudit.data.length===0);
 const audit=await api('/rest/v1/verified_review_audit?select=event_kind','GET',undefined,admin.token);
 pass('admin sees durable submitted, moderation and reply events',audit.ok&&audit.data.length>=4);
 const second=await bookAndComplete();
 const browser=await chromium.launch();
 try{
  const ownerView=await browse(browser,author,'reviews.html',390);
  try{
   await ownerView.page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   pass('mobile owner reviews page is responsive',
    await ownerView.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   const option=ownerView.page.locator('#appointment option[value="'+second+'"]');
   await option.waitFor({state:'attached',timeout:30000});
   await ownerView.page.locator('#appointment').selectOption(second);
   await ownerView.page.locator('#rating').selectOption('4');
   await ownerView.page.locator('#feedback').fill('Synthetic browser review from an authenticated completed consultation.');
   await ownerView.page.locator('#submit').click();
   await ownerView.page.getByText('Review submitted for independent moderation.',{exact:false}).waitFor({timeout:30000});
   pass('mobile owner submits actual private review through SDK and RLS',
    await ownerView.page.locator('#history').getByText('Synthetic browser review',{exact:false}).isVisible());
   const adminView=await browse(browser,admin,'admin-verified-reviews.html',1280);
   try{
    const pending=adminView.page.locator('#pending article').filter({hasText:'Synthetic browser review'});
    await pending.waitFor({state:'visible',timeout:30000});
    pass('authenticated administrator browser sees real unmoderated feedback',await pending.isVisible());
    await pending.locator('textarea').fill('Independently reviewed synthetic feedback with no private identifiers');
    adminView.page.once('dialog',d=>d.accept());
    await pending.getByRole('button',{name:'Publish verified review'}).click();
    await adminView.page.getByText('Independent moderation decision recorded.',{exact:false}).waitFor({timeout:30000});
    pass('administrator browser approves private completed-consultation feedback',await pending.count()===0);
    const reported=adminView.page.locator('#reports article').filter({hasText:reviewId});
    await reported.waitFor({state:'visible',timeout:30000});
    await reported.locator('textarea').fill('Independent browser moderation confirms report requires privacy review');
    adminView.page.once('dialog',d=>d.accept());
    await reported.getByRole('button',{name:'Flag reported review and remove public visibility'}).click();
    await adminView.page.getByText('Reported review was flagged and removed from public display.',{exact:false}).waitFor({timeout:30000});
    const hiddenAgain=await api('/rest/v1/public_consultation_reviews?select=review_id&review_id=eq.'+reviewId,'GET',undefined,anon);
    pass('administrator browser can unpublish reported review through moderation RPC',hiddenAgain.ok&&hiddenAgain.data.length===0);

   }finally{await adminView.ctx.close();}
  }finally{await ownerView.ctx.close();}
  const vetView=await browse(browser,vet,'professional-reviews.html',390);
  try{
   await vetView.page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   const card=vetView.page.locator('#reviews article').filter({hasText:'Synthetic browser review'});
   await card.waitFor({state:'visible',timeout:30000});
   pass('assigned veterinarian mobile workspace sees approved review',
    await card.isVisible()&&await vetView.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   await card.locator('textarea').fill('Our clinic appreciates your thoughtful review and the opportunity to help.');
   vetView.page.once('dialog',d=>d.accept());
   await card.getByRole('button',{name:'Publish veterinarian reply'}).click();
   await vetView.page.getByText('Verified veterinarian response published.',{exact:false}).waitFor({timeout:30000});
   pass('veterinarian publishes factual public response through authenticated browser',
    await vetView.page.locator('#reviews').getByText('Our clinic appreciates',{exact:false}).isVisible());
  }finally{await vetView.ctx.close();}
  const publicView=await browse(browser,null,'top-doctors.html',390);
  try{
   await publicView.page.getByText('No qualifying community-reviewed doctors found.',{exact:false}).waitFor({timeout:30000});
   pass('public Top Doctors page refuses unsupported ranking claims',
    await publicView.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  }finally{await publicView.ctx.close();}
 }finally{await browser.close();}
 console.log('VERIFIED CONSULTATION REVIEWS AUTH/RLS/BROWSER TOTAL '+count+' PASSED; synthetic isolated QA, no clinical outcomes certified');
})().catch(error=>{console.error('FAIL verified reviews '+String(error.stack||error).replace(/[A-Za-z0-9_-]{50,}/g,'[REDACTED]'));process.exitCode=1});
