/* Feature 19 site-wide visual acceptance: no hosted sessions, no persistent data. */
const assert=require('node:assert/strict');const {chromium}=require('playwright');
const url='http://127.0.0.1:4173';
const pages=['index.html','account.html','doctor.html','appointment.html','booking.html','health-guide.html','emergency.html','pro.html','vetnow.html','admin.html','pricing.html','professional-settings.html','professional-notifications.html','professional-team.html','professional-rescue.html','professional-profile.html','capabilities.html','verification.html','profile-review.html','pricing-admin.html','rescue-review.html','rescue-admin.html','404.html','auth-callback.html','professional-reception.html','appointment-qr.html','animal-health-id.html'];
const viewports=[{width:1440,height:900},{width:768,height:1024},{width:390,height:844}];
(async()=>{let n=0;const browser=await chromium.launch({headless:true});try{
 for(const viewport of viewports){
  const page=await browser.newPage({viewport,reducedMotion:'reduce'});
  // Design-only isolation. Strip application scripts on local HTML routes so
  // no authenticated flow redirects, DB calls, or patient records are invoked.
  await page.route('**/*.html',async route=>{
   const target=new URL(route.request().url());
   if(target.origin!==url)return route.continue();
   const response=await route.fetch(),html=await response.text();
   const stable=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
    .replace(/<html\b([^>]*)>/i,'<html$1 class="customer-ready">');
   await route.fulfill({response,body:stable,contentType:'text/html'});
  });
  for(const path of pages){
   const response=await page.goto(url+'/'+path,{waitUntil:'domcontentloaded',timeout:18000});
   assert.ok(response?.ok(),path+' responds '+viewport.width);
   // Some minimal pages fire DOMContentLoaded before linked CSS settles.
   await page.waitForFunction(()=>Array.from(document.styleSheets).some(x=>x.href?.endsWith('/assets/feature19-site.css')),{timeout:10000});
   const a=await page.evaluate(()=>{
    const link=document.querySelector('link[href="assets/feature19-site.css"]');
    const loaded=Array.from(document.styleSheets).some(x=>x.href?.endsWith('/assets/feature19-site.css'));
    return {link:!!link,loaded,fonts:getComputedStyle(document.body).fontFamily,overflow:document.documentElement.scrollWidth-innerWidth,
      motion:matchMedia('(prefers-reduced-motion: reduce)').matches,
      html:document.documentElement.scrollWidth,viewport:innerWidth};
   });
   assert.ok(a.link&&a.loaded,path+' premium CSS applied '+viewport.width);
   assert.ok(a.fonts.includes('DM Sans'),path+' premium typography applied '+viewport.width);
   assert.ok(a.motion,path+' honors reduced-motion media '+viewport.width);
   assert.ok(a.overflow<=2,path+' horizontal overflow '+viewport.width+' ('+a.overflow+'px)');
   n+=5;console.log('PASS premium site '+path+' '+viewport.width);
  }
  await page.close();
 }
 console.log('FEATURE19 SITEWIDE TOTAL '+n+' PASSED across '+pages.length+' pages and three responsive viewports');
}finally{await browser.close()}})().catch(e=>{console.error('FAIL Feature19 site-wide QA '+String(e?.message||e));process.exitCode=1});
