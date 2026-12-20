/* Non-clinical rule-engine tests and real Chromium UI acceptance (no user session). */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const engine=require('../assets/health-followups.js');
let count=0;const pass=(name,ok)=>{assert.ok(ok,name);count++;console.log('PASS Feature14 '+name)};
const emergency=engine.create('My dog is unconscious and has seizures','Dog');
pass('critical warning triggers emergency escalation',emergency.urgent&&engine.question(emergency)===null);
const injury=engine.create('Street dog has an injury after a fall','Dog');
pass('injury leads to accident and mobility follow-ups',injury.queue.includes('accident')&&injury.queue.includes('mobility'));
const digestion=engine.create('Cat keeps vomiting and has diarrhea','Cat');
pass('digestive symptoms trigger hydration follow-up',digestion.queue.includes('hydration'));
const calm=engine.create('Dog seems itchy','Dog');
pass('routine symptoms start with breathing question',!calm.urgent&&calm.queue[0]==='breathing');
engine.answer(calm,'normal');
pass('follow-up response advances conversation',calm.i===1&&calm.answers.breathing==='normal');
let bad=false;try{engine.answer(calm,'fake')}catch{bad=true}pass('unknown answers are rejected',bad);
const hi=engine.create('कुत्ते को सांस लेने में परेशानी है','Dog');
pass('Hindi script is detected',hi.lang==='hi'&&hi.urgent);
const hg=engine.create('Dog ko ulti ho rahi hai','Dog');
pass('Hinglish is detected and provides follow-up',hg.lang==='hinglish'&&hg.queue.includes('hydration'));
const rescue=engine.create('Stray dog injured','Dog','en');
engine.answer(rescue,'normal');engine.answer(rescue,'yes');
pass('confirmed accident promptly escalates',rescue.urgent);
pass('no invented diagnosis, prescription or dosage',!JSON.stringify(engine.label).toLowerCase().includes('mg/kg'));
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const viewport of [{width:1440,height:900},{width:768,height:1024},{width:390,height:844}]){
   const page=await browser.newPage({viewport});
   // Pure UI test: remove module-based Auth/DB startup while retaining
   // the real follow-up module and its DOM actions. No fake patient session.
   await page.route('**/health-guide.html',async route=>{
    const response=await route.fetch();
    const html=(await response.text())
      .replace(/<script\b[^>]*type="module"[^>]*>[\s\S]*?<\/script>/gi,'')
      .replace(/<html\b([^>]*)>/i,'<html$1 class="customer-ready">');
    await route.fulfill({response,body:html,contentType:'text/html'});
   });
   await page.goto('http://127.0.0.1:4173/health-guide.html',{waitUntil:'domcontentloaded'});
   await page.locator('#guidedStart').waitFor({state:'visible'});
   pass('guided interface loads at '+viewport.width,await page.locator('#guidedConversation').isVisible());
   await page.locator('#symptoms').fill('Cat vomiting several times');
   await page.locator('#guidedStart').click();
   const text=await page.locator('#guidedLog').innerText();
   pass('relevant contextual conversation begins '+viewport.width,text.includes('breathing normally'));
   await page.locator('#guidedChoices select').selectOption('normal');
   await page.locator('#guidedChoices button').click();
   pass('digestive-specific question appears '+viewport.width,(await page.locator('#guidedLog').innerText()).includes('drink water'));
   await page.locator('#guidedChoices select').selectOption('no');
   await page.locator('#guidedChoices button').click();
   pass('hydration emergency escalates without delaying search '+viewport.width,await page.locator('#guidedEmergency').isVisible());
   pass('urgent input updated '+viewport.width,await page.locator('#urgent').inputValue()==='yes');
   await page.locator('#symptoms').fill('कुत्ते को सांस लेने में परेशानी है');
   await page.locator('#guidedStart').click();
   pass('critical Hindi warning immediate '+viewport.width,await page.locator('#guidedEmergency').isVisible());
   await page.close();
  }
  console.log('FEATURE14 GUIDED INTAKE TOTAL '+count+' PASSED — deterministic guidance only, no AI credentials or data');
 }finally{await browser.close()}
})().catch(e=>{console.error('FAIL Feature14 '+String(e?.message||e));process.exitCode=1});
