/* Public animal SOS: genuine anonymous Supabase RLS + desktop/mobile DOM and axe.
 * Synthetic providers only; never claim real-time availability or dispatch.
 */
const assert=require('node:assert/strict'),{chromium}=require('playwright'),AxeBuilder=require('@axe-core/playwright').default;
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);
let n=0;function pass(label,ok){assert.ok(ok,label);n++;console.log('PASS SOS '+label)}
async function api(path,method,body){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+service,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify(body)});
 let data=null;try{data=await r.json()}catch{}return{ok:r.ok,data};
}
(async()=>{
 const now=new Date().toISOString();
 const clinic=(name,services,species,approved,published)=>({name,doctor_details:'Synthetic emergency listing',address:'QA Avenue',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'9876543210',latitude:19.07,longitude:72.88,consultation_fee_paise:0,services,species,doctor_name:'QA Doctor',registration_number:'QA-ONLY',registration_authority:'QA',identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,verification_status:approved?'approved':'pending',active:true,published});
 const seeded=await api('/rest/v1/clinics?select=*','POST',[
 clinic('QA Emergency Dog Hospital',['emergency','consultation'],['Dog'],true,true),
 clinic('QA Non Emergency Clinic',['consultation'],['Dog'],true,true),
 clinic('QA Cat Emergency Clinic',['emergency'],['Cat'],true,true),
 clinic('QA Unpublished Emergency',['emergency'],['Dog'],true,false)]);
 assert.ok(seeded.ok&&seeded.data.length===4,'synthetic directory fixtures');
 const browser=await chromium.launch({headless:true});
 try{
  for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
   const context=await browser.newContext({viewport,reducedMotion:'reduce'});
   await context.addInitScript(()=>{window.__geoCount=0;const old=window.navigator.geolocation;
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(){window.__geoCount++;throw Error('Never request geo without user action')}}});
    window.open=(...args)=>{window.__manualShare=args;return null;};
   });
   await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==app||!u.pathname.endsWith('.html'))return route.continue();
    const response=await route.fetch(),body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
    return route.fulfill({response,body,contentType:'text/html'});
   });
   const page=await context.newPage();await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
   pass('public SOS guidance visible without login '+viewport.width,await page.getByRole('heading',{name:'Animal emergency SOS'}).isVisible());
   pass('location permission never requested by default '+viewport.width,(await page.evaluate(()=>window.__geoCount))===0);
   await page.locator('#city').fill('Mumbai');await page.locator('#species').selectOption('Dog');
   await page.locator('#search').click();
   await page.getByRole('heading',{name:'QA Emergency Dog Hospital'}).waitFor({timeout:30000});
   const results=await page.locator('#results').innerText();
   pass('only approved matching emergency species appears '+viewport.width,results.includes('QA Emergency Dog Hospital')&&!results.includes('QA Non Emergency Clinic')&&!results.includes('QA Cat Emergency Clinic')&&!results.includes('QA Unpublished Emergency'));
   pass('no response time or dispatch promised '+viewport.width,results.includes('Availability NOT confirmed')&&!results.includes('minutes away'));
   pass('real clickable call link appears '+viewport.width,(await page.locator('#results a[href^="tel:"]').count())===1);
   pass('grounded directions link appears '+viewport.width,(await page.locator('#results a[href^="https://www.google.com/maps/search/"]').count())===1);
   await page.locator('#whatsapp').click();
   pass('WhatsApp manual action requires click '+viewport.width,(await page.evaluate(()=>window.__manualShare?.[0]||'')).startsWith('https://wa.me/?text='));
   const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   const blocking=axe.violations.filter(x=>x.impact==='critical'||x.impact==='serious');
   console.log('SOS AXE '+viewport.width+' '+JSON.stringify(axe.violations.map(x=>({id:x.id,impact:x.impact,targets:x.nodes.slice(0,5).map(n=>n.target.join(' '))}))));
   pass('public SOS has no severe axe issues '+viewport.width,blocking.length===0);
   pass('public SOS has no horizontal overflow '+viewport.width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   await context.close();
  }
 }finally{await browser.close()}
 console.log('FEATURE15 PUBLIC SOS TOTAL '+n+' PASSED; local synthetic providers only, no live dispatch validation');
})().catch(e=>{console.error('FAIL public SOS '+String(e.message||e));process.exitCode=1});
