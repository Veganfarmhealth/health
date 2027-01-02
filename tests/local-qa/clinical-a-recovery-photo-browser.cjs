/* A-06: genuine authenticated owner recovery photographs, private before-after comparison. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const site='http://127.0.0.1:4173',base='http://127.0.0.1:54321',
 anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted QA refused');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMB/DXemwAAAABJRU5ErkJggg==','base64');
let n=0;const pass=(label,ok)=>{assert.ok(ok,label);console.log('PASS clinical recovery photo browser '+label);n++};
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
  Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
async function user(label){
 const email='qa-photo-browser-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const s=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok&&s.data.access_token);
 return{id:a.data.id,email,password,token:s.data.access_token,session:s.data};
}
async function sessionPage(browser,person,animal){
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 await grantLoopbackAccess(context,site);
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==site||!(url.pathname.endsWith('.html')||url.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch();
  const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:url.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();await page.goto(site+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,email,password,id})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const db=createClient(base,anon);
  const login=await db.auth.signInWithPassword({email,password});
  if(login.error||!login.data.session)throw Error('Genuine local browser sign-in failed: '+(login.error?.code||login.error?.name||'no-session'));
  const identity=await db.auth.getUser();
  if(identity.error||identity.data.user?.id!==id)throw Error('Local browser identity verification failed');
 },{base,anon,email:person.email,password:person.password,id:person.id});
 await page.goto(site+'/medical-timeline.html?animal='+encodeURIComponent(animal),{waitUntil:'domcontentloaded'});
 return{context,page};
}
(async()=>{
 const [owner,other]=await Promise.all([user('owner'),user('other')]);
 const inserted=await api('/rest/v1/customer_animals?select=id','POST',{name:'QA Photo Recovery Patient',species:'Dog'},owner.token);
 assert.ok(inserted.ok&&inserted.data.length===1);const animal=inserted.data[0].id;
 const browser=await chromium.launch();
 try{
  const own=await sessionPage(browser,owner,animal);try{
   const page=own.page;await page.locator('#panel').waitFor({state:'visible',timeout:30000});
   await page.locator('#photoList').getByText('No private recovery photographs recorded yet.').waitFor({timeout:30000});
   let postCount=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().includes('/storage/v1/object/vfh-recovery-photos-private/'))postCount++});
   await page.locator('#photoFile').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('not a png')});
   await page.locator('#photoSubmit').click();
   await page.locator('#photoStatus').getByText('PNG file structure does not match its declared format.').waitFor({timeout:20000});
   pass('spoofed image rejected before Storage upload',postCount===0);
   for(const stage of ['before','after']){
    await page.locator('#photoStage').selectOption(stage);
    await page.locator('#photoNote').fill('Synthetic '+stage+' visual observation only');
    await page.locator('#photoFile').setInputFiles({name:'synthetic-'+stage+'.png',mimeType:'image/png',buffer:png});
    const expectedBefore=stage==='after'?2:1;
    await page.locator('#photoStatus').evaluate(el=>{el.textContent='';});
    await page.locator('#photoSubmit').click();
    await page.locator('#photoStatus').getByText('Your private recovery photograph was saved with an audit record.').waitFor({timeout:30000});
    await page.waitForFunction(async ({base,anon,token,animal,expectedBefore})=>{
      const response=await fetch(base+'/rest/v1/animal_recovery_photos?select=id,stage&animal_id=eq.'+animal,
        {headers:{apikey:anon,Authorization:'Bearer '+token}});
      if(!response.ok)return false;
      const rows=await response.json();return rows.length>=expectedBefore;
    },{base,anon,token:owner.token,animal,expectedBefore},{timeout:30000});
    const rows=await api('/rest/v1/animal_recovery_photos?select=id,stage&animal_id=eq.'+animal,'GET',undefined,owner.token);
    pass('mobile owner uploads '+stage+' photo to real private Storage',rows.ok&&rows.data.length>=expectedBefore&&rows.data.some(x=>x.stage===stage));
   }
   pass('exactly two genuine private Storage upload requests',postCount===2);
   const rows=await api('/rest/v1/animal_recovery_photos?select=id,stage,storage_path&animal_id=eq.'+animal,'GET',undefined,owner.token);
   pass('two metadata rows preserve separate before and after stages',rows.ok&&rows.data.length===2);
   // The API can commit photo metadata before the owner's private Storage
   // previews finish loading. Do not click during that authenticated refresh.
   await page.waitForFunction(()=>{
    // Unified baseline renders a private preview ONLY after its owner chooses
    // View privately. The compare action downloads two authorized images itself.
    const before=document.querySelector('#compareBefore');
    const after=document.querySelector('#compareAfter');
    const button=document.querySelector('#photoCompareButton');
    return !!before&&!!after&&!!button&&!button.disabled
      &&before.options.length===2&&after.options.length===2
      &&before.value!==after.value;
   },null,{timeout:30000});
   pass('private comparison selections loaded without exposing thumbnail bytes',
     await page.locator('#compareBefore option').count()===2&&
     await page.locator('#photoList img').count()===0);
   await page.locator('#photoCompareButton').click();
   await page.locator('#photoComparison img').first().waitFor({state:'visible',timeout:30000});
   pass('before and after comparison displays two locally downloaded private images',
     await page.locator('#photoComparison img').count()===2&&
     await page.locator('#photoComparison img').first().getAttribute('src').then(x=>x.startsWith('blob:')));
   for(const width of [320,360,390,430,768,1440]){
    await page.setViewportSize({width,height:900});
    pass('private photo comparison fits viewport '+width,
     await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   }
   page.once('dialog',dialog=>dialog.accept());
   await page.locator('#photoList').getByRole('button',{name:'Remove private photo'}).first().click();
   await page.locator('#photoStatus').getByText('Private photograph removed from Storage and its metadata audit updated.').waitFor({timeout:30000});
   const remaining=await api('/rest/v1/animal_recovery_photos?select=id&animal_id=eq.'+animal,'GET',undefined,owner.token);
   pass('owner removes private Storage object and metadata with audit',remaining.ok&&remaining.data.length===1);
   const audit=await api('/rest/v1/animal_recovery_photo_audit?select=event_kind&animal_id=eq.'+animal,'GET',undefined,owner.token);
   pass('photo audit retains two upload and one removal events',audit.ok&&audit.data.length===3&&audit.data.some(x=>x.event_kind==='removed'));
   const outsider=await api('/rest/v1/animal_recovery_photos?select=id','GET',undefined,other.token);
   pass('foreign account never reads another animal photo',outsider.ok&&outsider.data.length===0);
   await page.evaluate(async({base,anon})=>{
    const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
    const db=createClient(base,anon);const r=await db.auth.signOut();if(r.error)throw Error('Sign-out failed');
   },{base,anon});
   await page.locator('#panel').waitFor({state:'hidden',timeout:20000});
   await page.waitForFunction(()=>document.querySelectorAll('#photoList img, #photoComparison img').length===0,null,{timeout:10000});
   pass('sign-out clears private photo and medical workspace',await page.locator('#photoList img, #photoComparison img').count()===0);
  }finally{await own.context.close()}
 }finally{await browser.close()}
 console.log('A-06 PRIVATE RECOVERY PHOTO AUTHENTICATED BROWSER '+n+' PASSED');
})().catch(e=>{console.error('FAIL A-06 recovery photo browser '+String(e.stack||e).replace(/[A-Za-z0-9_-]{48,}/g,'[REDACTED]'));process.exitCode=1});
