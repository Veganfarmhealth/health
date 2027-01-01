/* Feature 19: independent axe-core WCAG 2.0/2.1 A/AA audit on 51 integrated HTML pages (459 viewport scans).
 * Static document pass only. Dynamic authenticated role states require separate audits.
 * Policy: critical/serious violations block CI; moderate/minor are reported for triage.
 */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const AxeBuilder=require('@axe-core/playwright').default;
const BASE='http://127.0.0.1:4173';
const paths=['404.html','account-appeal.html','account.html','admin-account-appeals.html','admin-account-discovery.html','admin-account-enforcement.html','admin-healthcare-network.html','admin-identity-review.html','admin-professional-applications.html','admin-verified-reviews.html','admin.html','animal-caregiver.html','animal-health-id.html','appointment-qr.html','appointment.html','auth-callback.html','booking.html','capabilities.html','caregiver-medical.html','doctor.html','emergency.html','health-guide.html','healthcare-network.html','healthcare-provider.html','index.html','medical-timeline.html','pricing-admin.html','pricing.html','pro.html','professional-clinical-records.html','professional-doctor-schedule.html','professional-medical-shares.html','professional-notifications.html','professional-onboarding.html','professional-profile.html','professional-queue.html','professional-reception.html','professional-referrals.html','professional-rescue.html','professional-reviews.html','professional-settings.html','professional-team.html','profile-review.html','queue-board.html','queue-status.html','rescue-admin.html','rescue-review.html','reviews.html','top-doctors.html','verification.html','vetnow.html'];
(async()=>{
 const browser=await chromium.launch({headless:true});
 let scans=0,serious=0;
 try{
  for(const viewport of [{width:320,height:740},{width:360,height:780},{width:375,height:812},{width:390,height:844},{width:414,height:896},{width:430,height:932},{width:768,height:1024},{width:1440,height:900},{width:1920,height:1080}]){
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
 assert.equal(scans,459,'51 pages at all nine simulated viewports');
 assert.equal(serious,0,'Critical or serious axe violations require correction');
 console.log('FEATURE19 AXE STATIC AUDIT PASSED '+scans+' scans; moderate/minor findings still need triage; authenticated dynamic states not certified');
})().catch(e=>{console.error('FAIL axe static audit '+String(e.message||e));process.exitCode=1});
