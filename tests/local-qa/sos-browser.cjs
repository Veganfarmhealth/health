const grantLoopbackAccess=require('./grant-loopback-access.cjs');
/* Public animal SOS: genuine anonymous Supabase RLS + desktop/mobile DOM and axe.
 * Synthetic providers only; never claim real-time availability or dispatch.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium,webkit}=require('playwright'),AxeBuilder=require('@axe-core/playwright').default;
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);
let n=0;function pass(label,ok){assert.ok(ok,label);n++;console.log('PASS SOS '+label)}
async function api(path,method,body){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+service,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify(body)});
 let data=null;try{data=await r.json()}catch{}return{ok:r.ok,data};
}
(async()=>{
 const now=new Date().toISOString(),suffix=randomUUID().slice(0,8);
 const emergencyClinic='QA Emergency Dog Hospital '+suffix,nonEmergencyClinic='QA Non Emergency Clinic '+suffix,catEmergencyClinic='QA Cat Emergency Clinic '+suffix,unpublishedClinic='QA Unpublished Emergency '+suffix;
 const ambulanceDog='QA Ambulance Dog '+suffix,transportDog='QA Transport Dog '+suffix,pendingAmbulance='QA Pending Ambulance '+suffix,ambulanceCat='QA Ambulance Cat '+suffix,otherAreaTransport='QA Other Area Transport '+suffix;
 const clinic=(name,services,species,approved,published)=>({name,doctor_details:'Synthetic emergency listing',address:'QA Avenue',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'02223456789',whatsapp:name.startsWith('QA Emergency Dog Hospital ')?'9876543210':null,latitude:19.07,longitude:72.88,consultation_fee_paise:0,services,species,doctor_name:'QA Doctor',registration_number:'QA-ONLY',registration_authority:'QA',identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,verification_status:approved?'approved':'pending',active:true,published});
 const seeded=await api('/rest/v1/clinics?select=*','POST',[
 clinic(emergencyClinic,['emergency','consultation'],['Dog'],true,true),
 clinic(nonEmergencyClinic,['consultation'],['Dog'],true,true),
 clinic(catEmergencyClinic,['emergency'],['Cat'],true,true),
 clinic(unpublishedClinic,['emergency'],['Dog'],true,false)]);
 assert.ok(seeded.ok&&seeded.data.length===4,'synthetic directory fixtures');
 // Genuine anonymous directory query, with synthetic reviewers and reviewed/not-reviewed
 // transport providers in a dedicated QA PIN; never put these into production.
 const reviewer=await api('/auth/v1/admin/users','POST',{email:'qa-sos-'+randomUUID()+'@example.invalid',password:randomUUID()+randomUUID(),email_confirm:true});
 assert.ok(reviewer.ok&&reviewer.data.id,'synthetic reviewer identity');
 const provider=(name,category,pin,species,approved)=>({
  category,name,description:'Synthetic local SOS transport fixture, never real emergency availability',
  address:'987 QA Transport Street',city:'Mumbai',state:'Maharashtra',pin_code:pin,
  phone:'9876543210',species,capabilities:['transport'],approved,published:approved,active:approved,
  reviewed_by:approved?reviewer.data.id:null,verified_at:approved?now:null
 });
 const network=await api('/rest/v1/healthcare_network_providers?select=*','POST',[
  provider(ambulanceDog,'animal_ambulance','400099',['Dog'],true),
  provider(transportDog,'animal_transport','400099',['Dog'],true),
  provider(pendingAmbulance,'animal_ambulance','400099',['Dog'],false),
  provider(ambulanceCat,'animal_ambulance','400099',['Cat'],true),
  provider(otherAreaTransport,'animal_transport','400098',['Dog'],true)]);
 assert.ok(network.ok&&network.data.length===5,'synthetic healthcare transport fixtures');
 const browser=await (process.env.QA_BROWSER==='webkit'?webkit:chromium).launch({headless:true});
 try{
  for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
   const context=await browser.newContext({viewport,reducedMotion:'reduce'});
 await grantLoopbackAccess(const context=await browser.newContext({viewport,reducedMotion:'reduce'});,'http://127.0.0.1:4173');
   await context.addInitScript(()=>{window.__geoCount=0;
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(success,error){window.__geoCount++;error({code:1,message:'Permission denied by synthetic browser'});}}});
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
   await page.locator('#quickHelp').click();
   await page.getByText('Location permission unavailable or denied. Enter a city or PIN below to search manually.',{exact:true}).waitFor({timeout:30000});
   pass('one-tap SOS asks GPS only after user gesture and permits manual fallback '+viewport.width,
    (await page.evaluate(()=>window.__geoCount))===1&&await page.locator('#city').evaluate(el=>document.activeElement===el));
   await page.locator('#city').fill('Mumbai');await page.locator('#species').selectOption('Dog');
   await page.locator('#search').click();
   await page.locator('#results').getByRole('heading',{name:emergencyClinic}).first().waitFor({timeout:30000});
   const results=await page.locator('#results').innerText();
   pass('only approved matching emergency species appears '+viewport.width,results.includes(emergencyClinic)&&!results.includes(nonEmergencyClinic)&&!results.includes(catEmergencyClinic)&&!results.includes(unpublishedClinic));
   pass('no response time or dispatch promised '+viewport.width,results.includes('Availability NOT confirmed')&&!results.includes('minutes away'));
   const clinicCard=page.locator('#results article').filter({hasText:emergencyClinic});
   const landlineLinks=await clinicCard.locator('a[href^="tel:"]').evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href')));
   console.log('SOS LANDLINE HREFS '+viewport.width+' '+JSON.stringify(landlineLinks));
   pass('Indian landline has international callable format '+viewport.width,landlineLinks.includes('tel:+912223456789'));
   const directWhatsApp=await page.locator('#results a').filter({hasText:'WhatsApp clinic'}).first().getAttribute('href');
   pass('verified clinic WhatsApp link uses approved mobile number and no coordinates '+viewport.width,
    directWhatsApp?.startsWith('https://wa.me/919876543210?text=')&&!directWhatsApp.includes('19.07')&&!directWhatsApp.includes('72.88'));
   const directions=await clinicCard.locator('a[href*="google.com/maps/search"]').evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href')));
   console.log('SOS DIRECTIONS HREFS '+viewport.width+' '+JSON.stringify(directions));
   pass('grounded directions link appears '+viewport.width,directions.length===1&&directions[0].includes(encodeURIComponent(emergencyClinic)));
   await page.locator('#whatsapp').click();
   pass('WhatsApp manual action requires click '+viewport.width,(await page.evaluate(()=>window.__manualShare?.[0]||'')).startsWith('https://wa.me/?text='));
   // An approved directory profile is a contact, never live ambulance dispatch.
   await page.locator('#pin').fill('400099');await page.locator('#search').click();
   await page.getByRole('heading',{name:ambulanceDog}).waitFor({timeout:30000});
   const transport=await page.locator('#transportResults').innerText();
   pass('verified ambulance and transport categories shown '+viewport.width,transport.includes(ambulanceDog)&&transport.includes(transportDog));
   pass('unreviewed and other-species transport excluded '+viewport.width,!transport.includes(pendingAmbulance)&&!transport.includes(ambulanceCat));
   pass('other PIN transport excluded '+viewport.width,!transport.includes(otherAreaTransport));
    const ambulanceCard=page.locator('#transportResults article').filter({hasText:ambulanceDog});
    const transportCard=page.locator('#transportResults article').filter({hasText:transportDog});
    const ownPhoneCount=await ambulanceCard.locator('a[href^="tel:"]').count()+await transportCard.locator('a[href^="tel:"]').count();
    pass('transport contacts have clickable phone links '+viewport.width,ownPhoneCount===2);
    const ownDirectionCount=await ambulanceCard.locator('a[href^="https://www.google.com/maps/search/"]').count()+await transportCard.locator('a[href^="https://www.google.com/maps/search/"]').count();
    pass('transport contacts have grounded direction links '+viewport.width,ownDirectionCount===2);
   pass('no ambulance dispatch or live response time claimed '+viewport.width,transport.includes('Availability NOT confirmed')&&!transport.includes('minutes away')&&(await page.locator('#transportStatus').innerText()).includes('no dispatch was initiated'));
   await page.locator('#species').selectOption('Cat');await page.locator('#search').click();
   await page.getByRole('heading',{name:ambulanceCat}).waitFor({timeout:30000});
   const cats=await page.locator('#transportResults').innerText();
   pass('transport contacts respect selected species '+viewport.width,cats.includes(ambulanceCat)&&!cats.includes(ambulanceDog)&&!cats.includes(transportDog));
   // A transport service failure must not leave an older provider card visible.
   await page.route('**/rest/v1/healthcare_network_providers**',route=>route.abort('failed'));
   await page.locator('#search').click();
   await page.getByText('Transport directory unavailable. Call an emergency veterinary hospital directly.',{exact:true}).waitFor({timeout:30000});
   pass('failed transport request hides stale contacts '+viewport.width,(await page.locator('#transportResults article').count())===0);
   pass('transport failure does not falsely report live availability '+viewport.width,(await page.locator('#transportStatus').innerText()).includes('directory unavailable'));
   await page.unroute('**/rest/v1/healthcare_network_providers**');
   await page.locator('#locate').click();
   pass('GPS denial handled with manual city and PIN fallback '+viewport.width,(await page.locator('#locationStatus').innerText()).includes('denied')&&(await page.evaluate(()=>window.__geoCount))===2);
   // The global hover rule previously made this white secondary button green
   // without changing its dark text. Explicitly exercise the actual hover state.
   await page.locator('#locate').hover();
   const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   const blocking=axe.violations.filter(x=>x.impact==='critical'||x.impact==='serious');
   console.log('SOS AXE '+viewport.width+' '+JSON.stringify(axe.violations.map(x=>({id:x.id,impact:x.impact,targets:x.nodes.slice(0,5).map(n=>n.target.join(' '))}))));
   pass('public SOS has no severe axe issues '+viewport.width,blocking.length===0);
   pass('public SOS has no horizontal overflow '+viewport.width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   // Independently exercise the successful, explicitly requested GPS shortcut.
   await page.evaluate(()=>{
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
     getCurrentPosition(success){window.__geoCount++;success({coords:{latitude:19.07,longitude:72.88}});}
    }});
   });
   await page.locator('#city').fill('');await page.locator('#pin').fill('');
   await page.locator('#species').selectOption('Dog');
   await page.locator('#quickHelp').click();
   await page.locator('#results').getByRole('heading',{name:emergencyClinic}).first().waitFor({timeout:30000});
   const gpsOnly=await page.locator('#results').innerText();
   pass('one-tap permitted approximate GPS finds verified species-capable clinic '+viewport.width,
    gpsOnly.includes(emergencyClinic)&&gpsOnly.includes('Availability NOT confirmed'));
   pass('SOS shortcut does not expose precise coordinates or dispatch request '+viewport.width,
    !gpsOnly.includes('19.07')&&!gpsOnly.includes('72.88')&&
    (await page.locator('#quickStatus').innerText()).includes('Availability is not confirmed'));
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
   pass('page exit clears stale emergency contacts '+viewport.width,(await page.locator('#results article,#transportResults article').count())===0);
   pass('page exit resets search control '+viewport.width,await page.locator('#search').isEnabled());
   await context.close();
  }
 }finally{await browser.close()}
 console.log('FEATURE15 PUBLIC SOS TOTAL '+n+' PASSED; local synthetic providers only, no live dispatch validation');
})().catch(e=>{console.error('FAIL public SOS '+String(e.message||e));process.exitCode=1});
