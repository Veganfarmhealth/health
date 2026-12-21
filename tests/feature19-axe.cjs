/* Feature 19: independent axe-core WCAG audit on all 27 integrated HTML pages.
 * Static document pass only. Dynamic authenticated role states require separate audits.
 * Policy: critical/serious violations block CI; moderate/minor are reported for triage.
 */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const AxeBuilder=require('@axe-core/playwright').default;
const BASE='http://127.0.0.1:4173';
const paths=['index.html','account.html','doctor.html','appointment.html','booking.html','health-guide.html','emergency.html','pro.html','vetnow.html','admin.html','pricing.html','professional-settings.html','professional-notifications.html','professional-team.html','professional-rescue.html','professional-profile.html','capabilities.html','verification.html','profile-review.html','pricing-admin.html','rescue-review.html','rescue-admin.html','404.html','auth-callback.html','professional-reception.html','appointment-qr.html','animal-health-id.html'];
(async()=>{
 const browser=await chromium.launch({headless:true});
 let scans=0,serious=0;
 try{
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
   const context=await browser.newContext({viewport,reducedMotion:'reduce'});
   // A static audit cannot evaluate authenticated visibility, but may not contact production.
   await context.route('**/*',async route=>{
     const u=new URL(route.request().url());
     if(u.origin!==BASE)return route.abort();
     if(!u.pathname.endsWith('.html'))return route.continue();
     const result=await route.fetch(),html=(await result.text())
       .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
       .replace(/<html\b([^>]*)>/i,'<html$1 class="customer-ready">');
     return route.fulfill({response:result,body:html,contentType:'text/html'});
   });
   const page=await context.newPage();
   for(const path of paths){
    const resp=await page.goto(BASE+'/'+path,{waitUntil:'domcontentloaded'});
    assert.ok(resp?.ok(),path+' available');
    const outcome=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
    const blocking=outcome.violations.filter(v=>v.impact==='critical'||v.impact==='serious');
    serious+=blocking.length;scans++;
    const found=outcome.violations.map(v=>({rule:v.id,impact:v.impact,targets:v.nodes.slice(0,50).map(n=>n.target.join(' '))}));
    console.log('AXE PAGE '+path+' '+viewport.width+' '+JSON.stringify(found));
   }
   await context.close();
  }
 }finally{await browser.close()}
 assert.equal(scans,54,'27 pages at desktop and mobile');
 assert.equal(serious,0,'Critical or serious axe violations require correction');
 console.log('FEATURE19 AXE STATIC AUDIT PASSED '+scans+' scans; moderate/minor findings still need triage; authenticated dynamic states not certified');
})().catch(e=>{console.error('FAIL axe static audit '+String(e.message||e));process.exitCode=1});
