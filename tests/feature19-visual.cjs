/* Feature 19 visual regression: isolate local source from hosted auth and avoid production credentials. */
const assert=require('node:assert/strict');
const { chromium }=require('playwright');
const app='http://127.0.0.1:4173';
(async()=>{
 const browser=await chromium.launch({headless:true});
 let passed=0;const pass=(label,ok)=>{assert.ok(ok,label);passed++;console.log('PASS premium '+label)};
 try{
  for(const viewport of [{width:320,height:740},{width:360,height:780},{width:390,height:844},{width:430,height:932},{width:768,height:1024},{width:1440,height:900}]){
   const page=await browser.newPage({viewport,reducedMotion:'reduce'});
   await page.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
   await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==app||!u.pathname.endsWith('/assets/auth-guard.js'))return route.continue();
    const res=await route.fetch();
    await route.fulfill({response:res,body:"document.documentElement.classList.add('customer-ready');",contentType:'application/javascript'});
   });
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const response=await page.goto(app+'/index.html',{waitUntil:'domcontentloaded'});
   pass('home loads at '+viewport.width,response?.ok());
   await page.locator('.hero-visual .clinical-visual').waitFor({state:'visible'});
   pass('cinematic hero renders '+viewport.width,await page.locator('.hero-visual .clinical-visual').isVisible());
   pass('licensed veterinary photograph configured '+viewport.width,(await page.locator('.hero-visual .clinical-visual').evaluate(el=>getComputedStyle(el).backgroundImage)).includes('photo-1770836037289-e00e5f351d11'));
   pass('no horizontal overflow '+viewport.width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   pass('reduced motion prevents tilt '+viewport.width,await page.locator('.hero-visual .clinical-visual').evaluate(el=>getComputedStyle(el).transform==='none'));
   pass('no uncaught client errors '+viewport.width,errors.length===0);
   await page.close();
  }
  console.log('FEATURE19 PREMIUM VISUAL TOTAL '+passed+' PASSED: isolated local browser regression');
 }finally{await browser.close()}
})().catch(e=>{console.error('FAIL premium QA '+String(e?.message||e));process.exitCode=1});
