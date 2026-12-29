/* B-10 genuine local Auth + Chromium evidence quarantine UI.
 * Private local Supabase Edge and Storage; not an operational medical release.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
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
 const ctx=await browser.newContext({viewport:{width:390,height:850},reducedMotion:'reduce'});
 await ctx.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await ctx.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==site||!(url.pathname.endsWith('.html')||url.pathname.endsWith('.js')))return route.continue();
  const res=await route.fetch();
  const body=(await res.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',root)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response:res,body,contentType:url.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await ctx.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('crash',()=>errors.push('WEBKIT_PAGE_CRASH'));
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
 return{ctx,page,errors};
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
   await page.locator('#description').fill('Synthetic private evidence checked through a real Chromium upload');
   await page.locator('#file').setInputFiles({name:'synthetic-rescue-proof.pdf',mimeType:'application/pdf',buffer:bytes});
   const submit=page.locator('#submit');
   const beforeClick=await submit.evaluate(el=>{
    const s=getComputedStyle(el),r=el.getBoundingClientRect();
    return {text:el.textContent,disabled:el.disabled,hidden:el.hidden,
     display:s.display,visibility:s.visibility,opacity:s.opacity,
     rect:{x:r.x,y:r.y,width:r.width,height:r.height},
     offsetParent:!!el.offsetParent,animations:el.getAnimations().length};
   });
   console.log('B10 EVIDENCE SUBMIT PRECLICK '+JSON.stringify(beforeClick));
   const scrollDiagnostic=await page.evaluate(async()=>{
    document.documentElement.style.setProperty('scroll-behavior','auto','important');
    document.body.style.setProperty('scroll-behavior','auto','important');
    const el=document.getElementById('submit');
    const top=el.getBoundingClientRect().top+window.scrollY;
    window.scrollTo(0,Math.max(0,top-window.innerHeight/2));
    const frames=[];
    for(let i=0;i<6;i++){
     await new Promise(resolve=>requestAnimationFrame(resolve));
     const r=el.getBoundingClientRect();
     frames.push({x:r.x,y:r.y,width:r.width,height:r.height,scrollY:window.scrollY,
      scrollHeight:document.documentElement.scrollHeight,
      scrollBehavior:getComputedStyle(document.documentElement).scrollBehavior,
      animations:el.getAnimations().length});
    }
    return frames;
   });
   console.log('B10 EVIDENCE WEBKIT SCROLL STABILITY '+JSON.stringify(scrollDiagnostic));
   const last=scrollDiagnostic.slice(-3);
   if(!last.every((r,i)=>i===0||(r.x===last[0].x&&r.y===last[0].y&&r.width===last[0].width&&r.height===last[0].height)))
    throw Error('Evidence submit control did not settle after native non-smooth scroll');
   await submit.waitFor({state:'visible',timeout:15000});
   await submit.click({timeout:15000});
   await page.getByText('Evidence privately received into quarantine.',{exact:false}).waitFor({timeout:30000});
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
