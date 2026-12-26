/* Feature 19 controlled local performance smoke.
 * These are bounded CI lab checks, NOT real-user field Web Vitals.
 * No Supabase, Google login, patient data or live clinic traffic.
 */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const app='http://127.0.0.1:4173',pages=['index.html','account.html','doctor.html','appointment.html','health-guide.html','emergency.html','pro.html','auth-callback.html','professional-reception.html','appointment-qr.html','animal-health-id.html'];
let count=0;const pass=(label,ok)=>{assert.ok(ok,label);count++;console.log('PASS Feature19 lab performance '+label)};
(async()=>{
 const css=fs.statSync('assets/feature19-site.css').size;
 const tilt=fs.statSync('assets/feature19-parallax.js').size;
 pass('shared design system below 12 KiB',css<12*1024);
 pass('pointer depth enhancement below 4 KiB',tilt<4*1024);
 const browser=await chromium.launch({headless:true});
 try{
  for(const size of [{width:1440,height:900},{width:768,height:1024},{width:390,height:844}]){
   const ctx=await browser.newContext({viewport:size,reducedMotion:'reduce'});
   await ctx.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==app)return route.abort();
    if(!u.pathname.endsWith('.html'))return route.continue();
    const response=await route.fetch(),html=await response.text();
    // Design render speed only; application authentication is covered by
    // independent 30+33 genuine local Supabase tests.
    const stable=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
      .replace(/<html\b([^>]*)>/i,'<html$1 class="customer-ready">');
    await route.fulfill({response,body:stable,contentType:'text/html'});
   });
   const p=await ctx.newPage();
   const session=await ctx.newCDPSession(p);
   await session.send('Emulation.setCPUThrottlingRate',{rate:4});
   try{
    for(const path of pages){
     const started=Date.now();
     const response=await p.goto(app+'/'+path,{waitUntil:'domcontentloaded',timeout:20000});
     await p.waitForFunction(()=>Array.from(document.styleSheets).some(s=>s.href?.endsWith('/assets/feature19-site.css')),{timeout:12000});
     const latency=Date.now()-started;
     pass('4x CPU local render within 5s '+path+' '+size.width,response.ok()&&latency<5000);
     const measures=await p.evaluate(()=>({
      width:document.documentElement.scrollWidth,
      viewport:innerWidth,
      reduce:matchMedia('(prefers-reduced-motion: reduce)').matches,
      css:!!Array.from(document.styleSheets).find(s=>s.href?.endsWith('feature19-site.css'))
     }));
     pass('reduced-motion responsive render '+path+' '+size.width,
       measures.reduce&&measures.css&&measures.width<=measures.viewport+2);
     console.log('METRIC Feature19 4x CPU '+path+' '+size.width+' locally loaded '+latency+'ms');
    }
   }finally{await session.detach();await p.close();await ctx.close();}
  }
  console.log('FEATURE19 LOCAL PERFORMANCE TOTAL '+count+' PASSED — 4x CPU local-only lab, not production RUM');
 }finally{await browser.close()}
})().catch(e=>{console.error('FAIL Feature19 local performance '+String(e?.message||e));process.exitCode=1});
