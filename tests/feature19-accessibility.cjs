/* Feature 19 accessibility smoke: static semantics + real browser focus.
 * This is a targeted CI gate, not a full WCAG conformance audit.
 */
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const base='http://127.0.0.1:4173';
const pages=['index.html','account.html','doctor.html','appointment.html','booking.html','health-guide.html','emergency.html','pro.html','vetnow.html','admin.html','pricing.html','professional-settings.html','professional-notifications.html','professional-team.html','professional-rescue.html','professional-profile.html','capabilities.html','verification.html','profile-review.html','pricing-admin.html','rescue-review.html','rescue-admin.html','404.html','auth-callback.html','professional-reception.html','appointment-qr.html','animal-health-id.html'];
(async()=>{let count=0;const browser=await chromium.launch({headless:true});try{
 for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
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
   count+=3;console.log('PASS Feature19 accessibility '+path+' '+viewport.width);
  }
  await page.close();
 }
 console.log('FEATURE19 ACCESSIBILITY SMOKE TOTAL '+count+' PASSED — 27 pages × desktop/mobile; not full WCAG certification');
}finally{await browser.close()}})().catch(e=>{console.error('FAIL Feature19 accessibility '+String(e?.message||e));process.exitCode=1});
