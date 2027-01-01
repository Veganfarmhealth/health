/* B-10 genuine local Auth + Chromium evidence quarantine UI.
 * Private local Supabase Edge and Storage; not an operational medical release.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium,webkit}=require('playwright');
const root='http://127.0.0.1:54321',site='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error('Hosted evidence browser QA refused');
let count=0;function pass(name,yes){assert.ok(yes,name);count++;console.log('PASS B10 EVIDENCE browser '+name)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(root+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
  Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}return{ok:r.ok,data,status:r.status};
}
async function person(label){
 const email='qa-b10-evidence-ui-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(a.ok&&a.data?.id);
 const b=await api('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(b.ok&&b.data?.access_token);
 return{id:a.data.id,session:b.data,token:b.data.access_token};
}
async function visit(browser,person,emergency){
 const ctx=await browser.newContext({viewport:{width:390,height:process.env.QA_BROWSER==='webkit'?1800:850},reducedMotion:'reduce'});
 await ctx.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await ctx.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==site||!(url.pathname.endsWith('.html')||url.pathname.endsWith('.js')))return route.continue();
  const res=await route.fetch();
  const body=(await res.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',root)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response:res,body,contentType:url.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await ctx.newPage(),errors=[],requestFailures=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('requestfailed',r=>requestFailures.push({url:r.url(),error:r.failure()?.errorText||'request failed'}));
 page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text().slice(0,200))});
 page.on('crash',()=>errors.push('PAGE_CRASH'));
 page.on('close',()=>errors.push('PAGE_CLOSED'));
 browser.on('disconnected',()=>errors.push('BROWSER_DISCONNECTED'));
 await page.goto(site+'/emergency.html',{waitUntil:'domcontentloaded'});
 if(person){
  await page.evaluate(async({root,anon,session})=>{
   const{createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
   const client=createClient(root,anon);
   const saved=await client.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
   if(saved.error||!saved.data.session)throw Error('Genuine local Auth session did not persist');
  },{root,anon,session:person.session});
 }
 errors.length=0;
 const res=await page.goto(site+'/rescue-evidence.html?emergency='+encodeURIComponent(emergency),{waitUntil:'domcontentloaded'});
 assert.ok(res?.ok());
 return{ctx,page,errors,requestFailures};
}
(async()=>{
 const [owner,outsider]=await Promise.all(['owner','other'].map(person));
 const registered=await api('/rest/v1/rpc/register_ownerless_rescue_animal','POST',{
  p_species:'Dog',p_label:'Synthetic evidence UI animal',p_nonce:randomUUID()},owner.token);
 assert.ok(registered.ok);
 const created=await api('/rest/v1/rpc/vfh_request_rescue_emergency','POST',{
  p_rescue:registered.data,p_urgency:'urgent',
  p_situation:'Synthetic browser quarantine demonstration',
  p_pickup_area:'Synthetic Mumbai rescue location'},owner.token);
 assert.ok(created.ok);const emergency=created.data;
 const browser=await (process.env.QA_BROWSER==='webkit'?webkit:chromium).launch();
 try{
  const signed=await visit(browser,owner,emergency);
  try{
   const page=signed.page;
   await page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   pass('signed-in current rescuer can open quarantine workspace',
    await page.getByText('No quarantined evidence recorded',{exact:false}).isVisible());
   const bytes=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
   const proofPath=path.join(os.tmpdir(),'synthetic-rescue-proof-'+randomUUID()+'.pdf');
   fs.writeFileSync(proofPath,bytes,{mode:0o600});
   await page.locator('#description').fill('Synthetic private evidence checked through a real Chromium upload');
   try {
    try {
     await page.locator('#file').setInputFiles(proofPath);
   } catch(error) {
    console.log('B10 EVIDENCE FILE INPUT DIAGNOSTIC '+JSON.stringify({
     pageClosed:page.isClosed(),browserConnected:browser.isConnected(),
     events:signed.errors,url:page.isClosed()?null:page.url(),
     fileInput:page.isClosed()?null:await page.locator('#file').evaluate(el=>({
      connected:el.isConnected,disabled:el.disabled,accept:el.accept,type:el.type,
      visible:!!el.getClientRects().length
     })).catch(e=>({error:e.message.slice(0,160)})),
     error:String(error.message).slice(0,240)
    }));
    throw error;
    }
    const submit=page.locator('#submit');
   await page.evaluate(()=>{document.documentElement.style.scrollBehavior='auto';document.querySelector('#submit').scrollIntoView({block:'center',behavior:'auto'});});
   await page.waitForTimeout(150);
   const submitBefore=await submit.boundingBox();
   await page.waitForTimeout(80);
   const submitAfter=await submit.boundingBox();
   console.log('B10 EVIDENCE SUBMIT BUTTON STABILITY '+JSON.stringify({before:submitBefore,after:submitAfter}));
   assert.ok(submitBefore&&submitAfter&&Math.abs(submitBefore.x-submitAfter.x)<0.5&&Math.abs(submitBefore.y-submitAfter.y)<0.5,'submit button must settle before genuine pointer click');
   await submit.click();
   try {
    await page.getByText('Evidence privately received into quarantine.',{exact:false}).waitFor({timeout:30000});
   } catch(error) {
    const diagnostic={
     status:await page.locator('#status').innerText().catch(e=>e.message.slice(0,160)),
     selectedFile:await page.locator('#file').evaluate(el=>({count:el.files?.length||0,
      name:el.files?.[0]?.name||null,size:el.files?.[0]?.size||0,type:el.files?.[0]?.type||null})).catch(e=>({error:e.message.slice(0,160)})),
     submitDisabled:await page.locator('#submit').isDisabled().catch(()=>null),
     pageClosed:page.isClosed(),browserConnected:browser.isConnected(),
     errors:signed.errors,requestFailures:signed.requestFailures
    };
    console.log('B10 EVIDENCE SUBMIT FAILURE DIAGNOSTIC '+JSON.stringify(diagnostic));
    throw error;
   }
   } finally { fs.rmSync(proofPath,{force:true}); }
   pass('owner submits actual file and sees quarantined metadata',
    await page.locator('#items .entry').count()===1&&
    (await page.locator('#items').innerText()).includes('quarantined'));
   pass('quarantine page displays no download action or signed URL',
    await page.locator('#items a').count()===0&&await page.getByRole('button',{name:/download/i}).count()===0);
   for(const width of [320,390,430,768,1440]){
    await page.setViewportSize({width,height:850});
    pass('quarantine layout fits '+width,
     await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   }
   pass('owner page has no JavaScript exceptions',signed.errors.length===0);
  }finally{await signed.ctx.close()}
  const foreign=await visit(browser,outsider,emergency);
  try{
   await foreign.page.getByText('Current case authorization or session denied',{exact:false}).waitFor({timeout:30000});
   pass('unrelated signed-in account cannot view evidence or upload form',
    await foreign.page.locator('#workspace').isHidden());
  }finally{await foreign.ctx.close()}
  const unsigned=await visit(browser,null,emergency);
  try{
   await unsigned.page.getByText('Sign in through My Account',{exact:false}).waitFor({timeout:30000});
   pass('signed-out visitor cannot view evidence',
    await unsigned.page.locator('#workspace').isHidden());
  }finally{await unsigned.ctx.close()}
 }finally{await browser.close()}
 console.log('B10 RESCUE EVIDENCE CHROMIUM '+count+' PASSED using local GoTrue and private Edge service');
})().catch(e=>{console.error('FAIL B10 EVIDENCE BROWSER '+String(e.stack||e).replace(/[A-Za-z0-9_-]{64,}/g,'[REDACTED]'));process.exitCode=1});
