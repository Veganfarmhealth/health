const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
/* Feature 08 administrator UI end-to-end acceptance.
 * Uses disposable local Supabase, synthetic clinics/users/prices and real browser RPC actions.
 * Hosted projects are explicitly refused.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
const root='http://127.0.0.1:54321',site='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error('Hosted pricing UI QA refused');
let passed=0;function pass(name,value){assert.ok(value,name);passed++;console.log('PASS pricing admin browser '+name)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(root+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
  Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;try{data=await r.json()}catch{}return{ok:r.ok,status:r.status,data};
}
async function user(label){
 const email='qa-price-ui-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const made=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(made.ok&&made.data?.id,'local Auth fixture created');
 const signed=await api('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(signed.ok&&signed.data?.access_token,'local Auth session created');
 return{id:made.data.id,email,password,session:signed.data,token:signed.data.access_token};
}
async function visit(browser,person){
 const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
 await grantLoopbackAccess(context,'http://127.0.0.1:4173');
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==site||!(url.pathname.endsWith('.html')||url.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch();
  const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',root)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:url.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(site+'/pricing-admin.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({root,anon,session})=>{
  const{createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
  const client=createClient(root,anon);
  const saved=await client.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
  if(saved.error||!saved.data.session)throw Error('Real local Auth session was not persisted');
 },{root,anon,session:person.session});
 await page.reload({waitUntil:'domcontentloaded'});
 return{context,page,errors};
}
(async()=>{
 const [admin,customer]=await Promise.all([user('admin'),user('customer')]);
 const adminRow=await api('/rest/v1/admin_users','POST',{user_id:admin.id},service);
 assert.ok(adminRow.ok,'platform admin role fixture');
 await upgradeToAal2(admin,anon);
 admin.session={...admin.session,access_token:admin.token,refresh_token:admin.refreshToken};
 const now=new Date().toISOString(),suffix=randomUUID().slice(0,8);
 const clinic=await api('/rest/v1/clinics?select=id','POST',{
  name:'Synthetic Pricing UI '+suffix,doctor_details:'Synthetic pricing admin browser fixture',
  address:'123 QA Pricing Road',city:'Mumbai',state:'Maharashtra',pin_code:'400001',
  phone:'0000000000',latitude:19.076,longitude:72.878,consultation_fee_paise:0,
  services:['consultation'],species:['Dog'],doctor_name:'Synthetic QA Vet',
  registration_number:'QA-PRICE-UI-'+suffix,registration_authority:'Synthetic QA',
  qualifications:'Synthetic QA qualification',identity_checked_at:now,registration_checked_at:now,
  qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true
 },service);
 assert.ok(clinic.ok&&clinic.data?.length===1,'synthetic clinic fixture');
 const clinicId=clinic.data[0].id;
 const draft=await api('/rest/v1/pricing_entries?select=id','POST',{
  clinic_id:clinicId,service_code:'qa_consultation',service_name:'QA UI draft '+suffix,
  species:['Dog'],price_type:'fixed',price_min_paise:25000,price_max_paise:null,
  rescuer_min_paise:null,rescuer_max_paise:null,inclusions:'Synthetic UI fixture',
  exclusions:'None',concession_terms:'None',is_active:true
 },service);
 assert.ok(draft.ok&&draft.data?.length===1,'draft price fixture');
 const published=await api('/rest/v1/pricing_entries?select=id','POST',{
  clinic_id:clinicId,service_code:'qa_follow_up',service_name:'QA UI published '+suffix,
  species:['Dog'],price_type:'fixed',price_min_paise:15000,price_max_paise:null,
  rescuer_min_paise:null,rescuer_max_paise:null,inclusions:'Synthetic published fixture',
  exclusions:'None',concession_terms:'None',is_active:true,reviewed_at:now
 },service);
 assert.ok(published.ok&&published.data?.length===1,'published price fixture');
 const publishAction=await api('/rest/v1/rpc/admin_review_pricing_entry','POST',
  {p_entry_id:published.data[0].id,p_approve:true},admin.token);
 assert.ok(publishAction.ok,'synthetic published price approved through administrator RPC');
 const bulk=Array.from({length:501},(_,i)=>({
  clinic_id:clinicId,service_code:'consultation',service_name:'QA pagination '+String(i+1).padStart(3,'0')+' '+suffix,
  species:['Dog'],price_type:'fixed',price_min_paise:10000+i,price_max_paise:null,
  rescuer_min_paise:null,rescuer_max_paise:null,inclusions:'Synthetic pagination fixture',
  exclusions:'None',concession_terms:'None',is_active:true
 }));
 const bulkIds=[];
 for(let offset=0;offset<bulk.length;offset+=100){
  const batch=await api('/rest/v1/pricing_entries?select=id','POST',bulk.slice(offset,offset+100),service);
  assert.ok(batch.ok&&Array.isArray(batch.data),'synthetic pricing pagination batch '+offset+' inserted');
  bulkIds.push(...batch.data.map(row=>row.id));
 }
 for(let offset=0;offset<bulkIds.length;offset+=25){
  const approvals=await Promise.all(bulkIds.slice(offset,offset+25).map(id=>
   api('/rest/v1/rpc/admin_review_pricing_entry','POST',{p_entry_id:id,p_approve:true},admin.token)));
  assert.ok(approvals.every(result=>result.ok),'independent administrator approves pagination fixture batch '+offset);
 }
 const report=await api('/rest/v1/pricing_reports?select=id','POST',{
  pricing_id:published.data[0].id,clinic_id:clinicId,
  details:'Synthetic UI discrepancy report '+suffix
 },customer.token);
 assert.ok(report.ok&&report.data?.length===1,'customer discrepancy fixture');
 const browser=await chromium.launch();
 try{
  const signed=await visit(browser,admin);
  try{
   const page=signed.page;
   await page.locator('#adminPanel').waitFor({state:'visible',timeout:30000});
   await page.locator('#clinic').selectOption(clinicId);
   await page.locator('#reviewEntry option').filter({hasText:'QA UI draft '+suffix}).waitFor({state:'attached',timeout:30000});
   pass('real administrator Auth session opens review workspace',await page.locator('#adminPanel').isVisible());
   pass('administrator loads more than 500 clinic prices without truncation',
    await page.locator('#entries article').count()===503&&await page.locator('#reviewEntry option').count()===503);
   await page.locator('#reviewEntry').selectOption(draft.data[0].id);
   page.once('dialog',dialog=>dialog.accept());
   await page.locator('#approve').click();
   await page.getByText('Price independently approved.',{exact:true}).waitFor({timeout:15000});
   const visible=await api('/rest/v1/public_treatment_pricing?select=id&id=eq.'+draft.data[0].id,'GET',undefined,anon);
   pass('administrator page approves through restricted RPC and publishes price',visible.ok&&visible.data?.length===1);
   await page.locator('#reviewEntry').selectOption(draft.data[0].id);
   page.once('dialog',dialog=>dialog.accept());
   await page.locator('#revoke').click();
   await page.getByText('Review revoked.',{exact:true}).waitFor({timeout:15000});
   const hidden=await api('/rest/v1/public_treatment_pricing?select=id&id=eq.'+draft.data[0].id,'GET',undefined,anon);
   pass('administrator page revokes approval and removes public price',hidden.ok&&hidden.data?.length===0);
   const reportCard=page.locator('#reports article').filter({hasText:'Synthetic UI discrepancy report '+suffix});
   await reportCard.waitFor({state:'visible',timeout:15000});
   await reportCard.getByRole('button',{name:'Mark reviewed'}).click();
   await page.getByText('Report marked reviewed',{exact:false}).waitFor({timeout:15000});
   const reviewed=await api('/rest/v1/pricing_reports?select=status&id=eq.'+report.data[0].id,'GET',undefined,service);
   pass('administrator page moderates discrepancy through restricted RPC',reviewed.ok&&reviewed.data?.[0]?.status==='reviewed');
   const resolvedCard=page.locator('#reports article').filter({hasText:'Synthetic UI discrepancy report '+suffix});
   await resolvedCard.getByRole('button',{name:'Mark resolved'}).click();
   await page.getByText('Report resolved',{exact:false}).waitFor({timeout:15000});
   const resolved=await api('/rest/v1/pricing_reports?select=status&id=eq.'+report.data[0].id,'GET',undefined,service);
   pass('administrator page resolves discrepancy and persists audited state',resolved.ok&&resolved.data?.[0]?.status==='resolved');
   pass('administrator page has no JavaScript exceptions',signed.errors.length===0);
  }finally{await signed.context.close()}
  const outsider=await visit(browser,customer);
  try{
   await outsider.page.getByText('No assigned clinic.',{exact:false}).waitFor({timeout:15000}).catch(()=>{});
   pass('ordinary customer cannot access administrator review controls',await outsider.page.locator('#adminPanel').isHidden());
   pass('unauthorized customer page has no JavaScript exceptions',outsider.errors.length===0);
  }finally{await outsider.context.close()}
  const publicContext=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
 await grantLoopbackAccess(publicContext,'http://127.0.0.1:4173');
  await publicContext.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
  await publicContext.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==site||!(url.pathname.endsWith('.html')||url.pathname.endsWith('.js')))return route.continue();
   const response=await route.fetch();
   const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',root)
    .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
   return route.fulfill({response,body,contentType:url.pathname.endsWith('.html')?'text/html':'application/javascript'});
  });
  const publicPage=await publicContext.newPage();
   const publicErrors=[];
   publicPage.on('pageerror',error=>publicErrors.push(error.message));
   publicPage.on('console',message=>{if(message.type()==='error')publicErrors.push(message.text());});
   const publicResponse=await publicPage.goto(site+'/pricing.html',{waitUntil:'domcontentloaded'});
   console.log('PRICING PUBLIC PAGE RESPONSE '+JSON.stringify({status:publicResponse?.status(),url:publicPage.url()}));
   assert.equal(publicResponse?.status(),200,'Public pricing directory must be reachable without login');
   assert.ok(new URL(publicPage.url()).pathname.endsWith('/pricing.html'),'Public pricing page must not redirect to account login');
   try{
    await publicPage.waitForFunction(()=>{const s=document.getElementById('search');return s&&!s.disabled;},null,{timeout:30000});
   }catch(error){
    const diagnostic=await publicPage.evaluate(()=>({
     readyState:document.readyState,searchExists:!!document.getElementById('search'),
     searchDisabled:document.getElementById('search')?.disabled,
     status:document.getElementById('status')?.textContent,
     serviceOptions:document.getElementById('service')?.options.length,
     pricingHelper:typeof window.VFPricing,
     pricingCards:document.querySelectorAll('#results .pricing-card').length
    })).catch(e=>({pageClosed:true,error:e.message}));
    console.log('PRICING PUBLIC DIRECTORY READY DIAGNOSTIC '+JSON.stringify({diagnostic,publicErrors}));
    throw error;
   }
  await publicPage.locator('#service').selectOption('consultation');
  await publicPage.locator('#species').selectOption('Dog');
  await publicPage.locator('#search').click();
  await publicPage.waitForFunction(expected=>document.querySelectorAll('#results .pricing-card').length===expected,501,{timeout:30000});
  pass('public directory paginates all 500+ reviewed prices',await publicPage.locator('#results .pricing-card').count()===501);
  await publicContext.close();
 }finally{await browser.close()}
 console.log('FEATURE 08 PRICING ADMIN BROWSER '+passed+' PASSED; disposable local Auth, DB and Chromium only');
})().catch(e=>{console.error('FAIL pricing admin browser '+String(e.stack||e).replace(/[A-Za-z0-9_-]{64,}/g,'[REDACTED]'));process.exitCode=1});
