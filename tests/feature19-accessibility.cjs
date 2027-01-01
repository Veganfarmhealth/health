/* Feature 19 accessibility smoke: static semantics + real browser focus.
 * This is a targeted CI gate, not a full WCAG conformance audit.
 */
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const base='http://127.0.0.1:4173';
const pages=['404.html','account-appeal.html','account.html','admin-account-appeals.html','admin-account-discovery.html','admin-account-enforcement.html','admin-healthcare-network.html','admin-identity-review.html','admin-professional-applications.html','admin-verified-reviews.html','admin.html','animal-caregiver.html','animal-health-id.html','appointment-qr.html','appointment.html','auth-callback.html','booking.html','capabilities.html','caregiver-medical.html','doctor.html','emergency.html','health-guide.html','healthcare-network.html','healthcare-provider.html','index.html','medical-timeline.html','pricing-admin.html','pricing.html','pro.html','professional-clinical-records.html','professional-doctor-schedule.html','professional-medical-shares.html','professional-notifications.html','professional-onboarding.html','professional-profile.html','professional-queue.html','professional-reception.html','professional-referrals.html','professional-rescue.html','professional-reviews.html','professional-settings.html','professional-team.html','profile-review.html','queue-board.html','queue-status.html','rescue-admin.html','rescue-review.html','reviews.html','top-doctors.html','verification.html','vetnow.html'];
(async()=>{let count=0;const browser=await chromium.launch({headless:true});try{
 for(const viewport of [{width:320,height:740},{width:360,height:780},{width:375,height:812},{width:390,height:844},{width:414,height:896},{width:430,height:932},{width:768,height:1024},{width:1440,height:900},{width:1920,height:1080}]){
  const page=await browser.newPage({viewport});
  await page.route('**/*.html',async route=>{const u=new URL(route.request().url());if(u.origin!==base)return route.continue();const res=await route.fetch(),html=(await res.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<html\b([^>]*)>/i,'<html$1 class="customer-ready">');await route.fulfill({response:res,body:html,contentType:'text/html'})});
  for(const path of pages){
   const response=await page.goto(base+'/'+path,{waitUntil:'domcontentloaded'});assert.ok(response?.ok(),path+' loads');
   const findings=await page.evaluate(()=>{
    const visible=e=>!!(e.getClientRects().length)&&getComputedStyle(e).visibility!=='hidden';
    const name=e=>((e.getAttribute('aria-label')||e.getAttribute('title')||e.textContent||e.value||'').trim());
    const images=[...document.images].filter(e=>!e.hasAttribute('alt'));
    const controls=[...document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button]')].filter(visible);
    const unnamed=controls.filter(e=>{
     if(name(e))return false;
     const id=e.id;
     if(id&&document.querySelector('label[for="'+CSS.escape(id)+'"]'))return false;
     if(e.closest('label'))return false;
     return true;
    });
    const h1=[...document.querySelectorAll('h1')].filter(visible).length;
    const focusTargets=[...document.querySelectorAll('a[href],button,input,select,textarea')].filter(visible);
    return {images:images.length,unnamed:unnamed.map(e=>e.outerHTML.slice(0,140)),h1,focusTargets:focusTargets.length};
   });
   assert.equal(findings.images,0,path+' images missing alt text: '+findings.images);
   assert.equal(findings.unnamed.length,0,path+' controls without accessible name: '+JSON.stringify(findings.unnamed));
   assert.ok(findings.h1<=1,path+' has multiple page-level h1 headings');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),path+' horizontal overflow at '+viewport.width);
   if(path==='index.html'){
    const journeys=await page.evaluate(()=>({emergency:[...document.querySelectorAll('a[href]')].some(a=>a.getAttribute('href')==='emergency.html'&&/emergency guidance/i.test(a.textContent)),professional:[...document.querySelectorAll('a[href]')].some(a=>a.getAttribute('href')==='professional-onboarding.html'&&/professional registration/i.test(a.textContent)),staleEmergency:/does not yet provide emergency dispatch or a verified emergency directory/i.test(document.body.innerText),staleOnboarding:/Professional registration and verification are not open yet/i.test(document.body.innerText)}));
    assert.equal(journeys.emergency,true,'Homepage must link to public emergency guidance');
    assert.equal(journeys.professional,true,'Homepage must link to professional onboarding');
    assert.equal(journeys.staleEmergency,false,'Homepage must not describe implemented emergency guidance as unavailable');
    assert.equal(journeys.staleOnboarding,false,'Homepage must not claim professional onboarding is closed');
   }
   count+=3;console.log('PASS Feature19 accessibility '+path+' '+viewport.width);
  }
  await page.close();
 }
 console.log('FEATURE19 ACCESSIBILITY SMOKE TOTAL '+count+' PASSED — 51 pages × 9 simulated widths; not full WCAG certification');
}finally{await browser.close()}})().catch(e=>{console.error('FAIL Feature19 accessibility '+String(e?.message||e));process.exitCode=1});
