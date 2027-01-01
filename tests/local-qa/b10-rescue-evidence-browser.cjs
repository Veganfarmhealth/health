const grantLoopbackAccess=require('./grant-loopback-access.cjs');
/* B-10 genuine local Auth + Chromium evidence quarantine UI.
 * Private local Supabase Edge and Storage; not an operational medical release.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {chromium,webkit}=require('playwright');
const {mkdtempSync,writeFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const root='http://127.0.0.1:54321',site='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error('Hosted evidence browser QA refused');
let count=0;function pass(name,yes){assert.ok(yes,name);count++;console.log('PASS B10 EVIDENCE browser '+name)}
// A structurally complete PDF fixture exercises real on-disk browser upload,
// private Edge validation and quarantine without relying on malformed bytes.
function syntheticValidPdf(){
 const objects=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>'
 ];
 let body='%PDF-1.4\n',offsets=[0];
 for(let i=0;i<objects.length;i++){
  offsets.push(Buffer.byteLength(body,'latin1'));
  body+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';
 }
 const xref=Buffer.byteLength(body,'latin1');
 body+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n';
 for(const offset of offsets.slice(1))body+=String(offset).padStart(10,'0')+' 00000 n \n';
 body+='trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return Buffer.from(body,'latin1');
}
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
 const viewportHeight=process.env.QA_BROWSER==='webkit'?1800:850;
 const ctx=await browser.newContext({viewport:{width:390,height:viewportHeight},reducedMotion:'reduce'});
 await grantLoopbackAccess(const ctx=await browser.newContext({viewport:{width:390,height:viewportHeight},reducedMotion:'reduce'});,'http://127.0.0.1:4173');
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
 const fixtureDir=mkdtempSync(join(tmpdir(),'vfh-evidence-ui-'));
 const fixturePath=join(fixtureDir,'synthetic-rescue-proof.pdf');
 writeFileSync(fixturePath,syntheticValidPdf(),{flag:'wx',mode:0o600});
 const browser=await (process.env.QA_BROWSER==='webkit'?webkit:chromium).launch();
 try{
  const signed=await visit(browser,owner,emergency);
  try{
   const page=signed.page;
   await page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   pass('signed-in current rescuer can open quarantine workspace',
    await page.getByText('No quarantined evidence recorded',{exact:false}).isVisible());
   // Use an actual file path for the positive quarantine upload.
   await page.locator('#description').fill('Synthetic private evidence checked through a real Chromium upload');
   await page.locator('#file').setInputFiles(fixturePath);
   console.log('B10 EVIDENCE FILE SELECTED '+JSON.stringify(await page.locator('#file').evaluate(el=>({files:el.files.length,name:el.files[0]?.name,size:el.files[0]?.size,type:el.files[0]?.type}))));
   const submit=page.locator('#submit');
   const beforeClick=await submit.evaluate(el=>{
    const s=getComputedStyle(el),r=el.getBoundingClientRect();
    return {text:el.textContent,disabled:el.disabled,hidden:el.hidden,
     display:s.display,visibility:s.visibility,opacity:s.opacity,
     rect:{x:r.x,y:r.y,width:r.width,height:r.height},
     offsetParent:!!el.offsetParent,animations:el.getAnimations().length};
   });
   console.log('B10 EVIDENCE SUBMIT PRECLICK '+JSON.stringify(beforeClick));
   // Keep the control inside the visual viewport, then independently assert
   // visibility, enabled state, hit target and multi-frame stability. Use a real
   // pointer click after those checks instead of weakening Playwright with force.
   await page.waitForTimeout(50);
    const clickCheck=await submit.evaluate((el,prior)=>{
     const r=el.getBoundingClientRect(),s=getComputedStyle(el);
     const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
     const stable=Math.abs(r.x-prior.x)<0.25&&Math.abs(r.y-prior.y)<0.25&&
      Math.abs(r.width-prior.width)<0.25&&Math.abs(r.height-prior.height)<0.25;
     return {disabled:el.disabled,display:s.display,visibility:s.visibility,opacity:s.opacity,
      pointerEvents:s.pointerEvents,rect:{x:r.x,y:r.y,width:r.width,height:r.height},
      innerHeight,stable,animations:el.getAnimations().length,
      inViewport:r.top>=0&&r.bottom<=innerHeight,
      hitTarget:hit===el||el.contains(hit)};
    },beforeClick.rect);
    console.log('B10 EVIDENCE WEBKIT CLICK PRECONDITIONS '+JSON.stringify(clickCheck));
   assert.ok(!clickCheck.disabled&&clickCheck.display!=='none'&&clickCheck.visibility!=='hidden'&&
    Number(clickCheck.opacity)>0&&clickCheck.pointerEvents!=='none'&&
    clickCheck.rect.width>0&&clickCheck.rect.height>0&&clickCheck.inViewport&&
    clickCheck.stable&&clickCheck.animations===0&&clickCheck.hitTarget,
    'WebKit upload button must be visible, enabled, stable and receive pointer input');
   try{
    await submit.click({timeout:15000});
    await page.getByText('Evidence privately received into quarantine.',{exact:false}).waitFor({timeout:30000});
   }catch(error){
    console.log('B10 EVIDENCE POST CLICK DIAGNOSTIC '+JSON.stringify({
     pageClosed:page.isClosed(),browserConnected:browser.isConnected(),events:signed.errors,
     url:page.isClosed()?null:page.url(),error:String(error.message).slice(0,240)
    }));
    throw error;
   }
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
 }finally{await browser.close();rmSync(fixtureDir,{recursive:true,force:true})}
 console.log('B10 RESCUE EVIDENCE CHROMIUM '+count+' PASSED using local GoTrue and private Edge service');
})().catch(e=>{console.error('FAIL B10 EVIDENCE BROWSER '+String(e.stack||e).replace(/[A-Za-z0-9_-]{64,}/g,'[REDACTED]'));process.exitCode=1});
