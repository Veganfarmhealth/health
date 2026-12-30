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
 const viewportHeight=process.env.QA_BROWSER==='webkit'?1800:850;
 const ctx=await browser.newContext({viewport:{width:390,height:viewportHeight},reducedMotion:'reduce'});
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
   if(process.env.QA_BROWSER==='webkit'){
    // Work around intermittent WebKit native file-transfer page closure.
    // Use a genuine File on the real input, dispatch its native events, then
    // retain the real pointer click and assert the real private upload response.
    await page.evaluate(({name,type,encoded})=>{
     const input=document.getElementById('file');
     const binary=atob(encoded),raw=new Uint8Array(binary.length);
     for(let i=0;i<binary.length;i++)raw[i]=binary.charCodeAt(i);
     const transfer=new DataTransfer();
     transfer.items.add(new File([raw],name,{type}));
     input.files=transfer.files;
     input.dispatchEvent(new Event('input',{bubbles:true}));
     input.dispatchEvent(new Event('change',{bubbles:true}));
    },{name:'synthetic-rescue-proof.pdf',type:'application/pdf',encoded:bytes.toString('base64')});
   }else{
    await page.locator('#file').setInputFiles({name:'synthetic-rescue-proof.pdf',mimeType:'application/pdf',buffer:bytes});
   }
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
   const clickCheck=await page.evaluate(async()=>{
    const el=document.getElementById('submit'),frames=[];
    for(let i=0;i<5;i++){
     await new Promise(resolve=>requestAnimationFrame(resolve));
     const r=el.getBoundingClientRect();
     frames.push({x:r.x,y:r.y,width:r.width,height:r.height});
    }
    const r=el.getBoundingClientRect(),s=getComputedStyle(el);
    const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    const stable=frames.slice(-3).every((v,i,a)=>i===0||
     Math.abs(v.x-a[0].x)<0.25&&Math.abs(v.y-a[0].y)<0.25&&
     Math.abs(v.width-a[0].width)<0.25&&Math.abs(v.height-a[0].height)<0.25);
    return {disabled:el.disabled,display:s.display,visibility:s.visibility,opacity:s.opacity,
     pointerEvents:s.pointerEvents,rect:{x:r.x,y:r.y,width:r.width,height:r.height},
     innerHeight,stable,animations:el.getAnimations().length,
     inViewport:r.top>=0&&r.bottom<=innerHeight,
     hitTarget:hit===el||el.contains(hit)};
   });
   console.log('B10 EVIDENCE WEBKIT CLICK PRECONDITIONS '+JSON.stringify(clickCheck));
   assert.ok(!clickCheck.disabled&&clickCheck.display!=='none'&&clickCheck.visibility!=='hidden'&&
    Number(clickCheck.opacity)>0&&clickCheck.pointerEvents!=='none'&&
    clickCheck.rect.width>0&&clickCheck.rect.height>0&&clickCheck.inViewport&&
    clickCheck.stable&&clickCheck.animations===0&&clickCheck.hitTarget,
    'WebKit upload button must be visible, enabled, stable and receive pointer input');
   await page.mouse.click(clickCheck.rect.x+clickCheck.rect.width/2,
    clickCheck.rect.y+clickCheck.rect.height/2);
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
