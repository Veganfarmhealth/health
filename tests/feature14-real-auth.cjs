const grantLoopbackAccess=require('./local-qa/grant-loopback-access.cjs');
/* Feature 14 real browser guided health intake with genuine local Supabase Auth, no production calls. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium}=require('playwright');
const auth='http://127.0.0.1:54321',app='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'local keys required');
let passed=0,externalDb=0;
function pass(label,yes){assert.ok(yes,label);passed++;console.log('PASS Feature14 genuine Auth '+label)}
async function api(path,body,serviceRole=false){
 const key=serviceRole?service:anon;
 const res=await fetch(auth+path,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.ok(res.ok,'local fixture HTTP '+res.status);return res.json();
}
(async()=>{
 const email='vf-guided-'+randomUUID()+'@example.com',password=randomUUID()+randomUUID();
 const user=await api('/auth/v1/admin/users',{email,password,email_confirm:true},true);
 const session=await api('/auth/v1/token?grant_type=password',{email,password});
 const verified=await fetch(auth+'/auth/v1/user',{headers:{apikey:anon,Authorization:'Bearer '+session.access_token}});
 pass('verified isolated Auth user',verified.ok&&(await verified.json()).id===user.id);
 const browser=await chromium.launch({headless:true});
 try{
  for(const viewport of [{width:1440,height:900},{width:768,height:1024},{width:390,height:844}]){
   const ctx=await browser.newContext({viewport});
 await grantLoopbackAccess(const ctx=await browser.newContext({viewport});,'http://127.0.0.1:4173');
   await ctx.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>{externalDb++;return route.abort()});
   await ctx.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==app||!(/\.html$/.test(url.pathname)||/\.js$/.test(url.pathname)))return route.continue();
    const response=await route.fetch();
    const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',auth)
      .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
    return route.fulfill({response,body,contentType:url.pathname.endsWith('.js')?'application/javascript':'text/html'});
   });
   const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   try{
    await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
    await page.evaluate(async x=>{
      const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
      const client=createClient(x.auth,x.anon);
      const result=await client.auth.setSession({access_token:x.access,refresh_token:x.refresh});
      if(result.error||!result.data.session)throw Error('real local session not persisted');
    },{auth,anon,access:session.access_token,refresh:session.refresh_token});
    await page.goto(app+'/health-guide.html',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>document.documentElement.classList.contains('customer-ready')&&document.getElementById('submit')?.disabled===false,null,{timeout:35000});
    pass('authenticated intake available '+viewport.width,await page.locator('#guidedStart').isVisible());
    pass('voice controls present '+viewport.width,await page.locator('#voiceStart').isVisible()&&await page.locator('#voiceLanguage').isVisible());
    pass('adjustable voice speed controls '+viewport.width,await page.locator('#voiceSpeed option').count()===6&&await page.locator('#voiceSpeed').inputValue()==='1');
    pass('pause and stop playback controls '+viewport.width,await page.locator('#voicePause').isVisible()&&await page.locator('#voiceSilence').isVisible());
    await page.locator('#voiceLanguage').selectOption('hinglish');
    pass('Hinglish speech input selection '+viewport.width,await page.locator('#voiceLanguage').inputValue()==='hinglish');
    await page.locator('#symptoms').fill('Cat vomiting and diarrhea');
    await page.locator('#guidedLanguage').selectOption('en');
    await page.locator('#guidedStart').click();
    pass('follow-up begins '+viewport.width,(await page.locator('#guidedLog').innerText()).includes('breathing normally'));
    await page.locator('#guidedChoices select').selectOption('normal');
    await page.locator('#guidedChoices button').click();
    pass('digestive-specific hydration question '+viewport.width,(await page.locator('#guidedLog').innerText()).includes('drink water'));
    await page.locator('#guidedChoices select').selectOption('no');
    await page.locator('#guidedChoices button').click();
    pass('emergency escalation updates urgent flag '+viewport.width,await page.locator('#guidedEmergency').isVisible()&&await page.locator('#urgent').inputValue()==='yes');
    pass('no automatic saving enabled '+viewport.width,!(await page.locator('#saveHistory').isChecked()));
    await page.locator('#guidedLanguage').selectOption('auto');
    await page.locator('#symptoms').fill('कुत्ते को सांस लेने में परेशानी है');
    await page.locator('#guidedStart').click();
    pass('Hindi emergency recognition '+viewport.width,await page.locator('#guidedEmergency').isVisible());
    pass('no uncaught application JS errors '+viewport.width,errors.length===0);
   }finally{await ctx.close()}
  }
  pass('never sent requests to production Supabase',externalDb===0);
  console.log('FEATURE14 REAL AUTH TOTAL '+passed+' PASSED; no paid AI or patient writes');
 }finally{await browser.close()}
})().catch(e=>{console.error('FAIL Feature14 real Auth QA '+String(e?.message||e).replace(/[A-Za-z0-9_-]{36,}/g,'[REDACTED]'));process.exitCode=1});
