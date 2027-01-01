/* Real isolated Auth browser purchase-free booking journey. Synthetic local Supabase only.
 * Checks published verified doctor, saved animal, VetNow slot, actual appointment insert,
 * appointment ticket, customer ownership and zero booking fee.
 */
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
const local='http://127.0.0.1:54321',app='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials required');
let passed=0,productionRequests=0;
const pass=(name,ok)=>{assert.ok(ok,name);passed++;console.log('PASS Feature19 booking '+name)};
async function api(path,method='GET',payload,token=service){
 const response=await fetch(local+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
  Prefer:'return=representation',Accept:'application/json',
  ...(payload===undefined?{}:{'Content-Type':'application/json'})},
  ...(payload===undefined?{}:{body:JSON.stringify(payload)})});
 const txt=await response.text();let data=null;
 try{data=JSON.parse(txt)}catch{}
 assert.ok(response.ok,'Local fixture API '+path.split('?')[0]+' returned HTTP '+response.status);
 return data;
}
const hours=h=>new Date(Date.now()+h*3600000).toISOString();
const dateIST=d=>new Date(new Date(d).getTime()+19800000).toISOString().slice(0,10);
(async()=>{
 const email='vf-booking-browser-'+randomUUID()+'@example.invalid';
 const password=randomUUID()+randomUUID();
 const u=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true});
 const session=await api('/auth/v1/token?grant_type=password','POST',{email,password},anon);
 const user=await api('/auth/v1/user','GET',undefined,session.access_token);
 pass('genuine isolated customer session',user.id===u.id&&!!session.access_token&&!!session.refresh_token);
 const createdAnimals=await api('/rest/v1/customer_animals?select=*','POST',{user_id:u.id,name:'Synthetic QA Dog',species:'Dog'},session.access_token);
 const registeredAnimal=createdAnimals[0];assert.ok(registeredAnimal?.id,'Registered animal fixture must have a permanent UUID');
 const checkedAt=new Date().toISOString();
 const clinic=[{
  name:'Synthetic Premium Appointment QA Clinic',doctor_details:'Local test veterinarian',
  address:'Synthetic Test Street',city:'Mumbai',state:'Maharashtra',pin_code:'400001',
  phone:'0000000000',latitude:19.0759,longitude:72.8777,consultation_fee_paise:125000,
  services:['consultation'],species:['Dog'],opening_hours:'By appointment',
  doctor_name:'Synthetic QA Doctor',registration_number:'QA-NOT-REAL',
  registration_authority:'Synthetic QA only',identity_checked_at:checkedAt,
  registration_checked_at:checkedAt,qualifications_checked_at:checkedAt,
  clinic_checked_at:checkedAt,verification_status:'approved',active:true,published:true
 }];
 const [c]=await api('/rest/v1/clinics?select=*','POST',clinic);
 const sizes=[{width:320,height:740},{width:360,height:780},{width:375,height:812},{width:390,height:844},{width:414,height:896},{width:430,height:932},{width:768,height:1024},{width:1440,height:900},{width:1920,height:1080}];
  const slotStarts=sizes.map((_,i)=>hours(72+i*24));
 const slots=await api('/rest/v1/vetnow_slots?select=*','POST',slotStarts.map(start=>({
  clinic_id:c.id,starts_at:start,ends_at:new Date(new Date(start).getTime()+1800000).toISOString(),
  capacity:1,is_open:true})));
 pass('nine independent synthetic VetNow slots created',slots.length===9);
 const browser=await chromium.launch({headless:true});
 try{
  for(let i=0;i<3;i++){
   const width=[1440,768,390][i],height=[900,1024,844][i];
   const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'});
   await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>{productionRequests++;return route.abort()});
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==app||!(/\.(html|js)$/.test(url.pathname)))return route.continue();
    const response=await route.fetch();
    const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',local)
      .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
    await route.fulfill({response,body,contentType:url.pathname.endsWith('.js')?'application/javascript':'text/html'});
   });
   const page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   try{
    await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
    await page.evaluate(async({local,anon,session})=>{
     const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
     const supabase=createClient(local,anon);
     const {data,error}=await supabase.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
     if(error||!data.session)throw Error('Local genuine Auth session initialization failed');
    },{local,anon,session});
    await page.goto(app+'/doctor.html?id='+encodeURIComponent(c.id),{waitUntil:'domcontentloaded'});
    await page.locator('#profile').waitFor({state:'visible',timeout:30000});
    pass('published verified doctor profile loads '+width,(await page.locator('#doctor').innerText()).includes('Synthetic QA Doctor'));
    pass('clinic shown as verified '+width,(await page.locator('#verified').innerText()).includes('Verified'));
    await page.goto(app+'/appointment.html?clinic='+encodeURIComponent(c.id)+'&date='+dateIST(slots[i].starts_at),{waitUntil:'domcontentloaded'});
    await page.locator('#details').waitFor({state:'visible',timeout:30000});
    pass('premium booking form loads '+width,await page.locator('#form').isVisible());
    pass('saved animal loaded from own account '+width,(await page.locator('#animal option').allTextContents()).some(x=>x.includes('Synthetic QA Dog')));
    await page.locator('#animal').selectOption(registeredAnimal.id);
    pass('explicit appointment animal UUID matches authenticated registration '+width,(await page.locator('#animal').inputValue())===registeredAnimal.id);
    await page.waitForFunction(id=>Array.from(document.querySelectorAll('#when option')).some(o=>o.value===id),slots[i].id,{timeout:25000});
    await page.locator('#when').selectOption(slots[i].id);
    await page.locator('#reason').fill('Synthetic local QA consultation; no real animal or treatment');
    pass('review displays zero platform booking and advance '+width,(await page.locator('#bookingReview').innerText()).includes('Booking fee: ₹0 · Advance: ₹0'));
    await page.locator('#confirmReview').check();
    await page.locator('#submitBooking').click();
    await page.locator('#ticket').waitFor({state:'visible',timeout:30000}).catch(async original=>{
     const status=await page.locator('#status').textContent().catch(()=>'(status unavailable)');
     const formValid=await page.locator('#form').evaluate(el=>el.checkValidity()).catch(()=>false);
     throw new Error('Customer booking did not produce a ticket. Displayed status: '+status+'; HTML form valid: '+formValid+'; JavaScript errors: '+errors.join('; '));
    });
    pass('real appointment form submission yields ticket '+width,await page.locator('#ticket').isVisible());
    // Ticket panel becomes visible before an additional async profile read and the action handlers are set.
    // Wait for the actual action to be wired; checking immediately after ticket visibility is racy.
    await page.locator('#ticketActions').waitFor({state:'visible',timeout:15000});
    await page.waitForFunction(()=>typeof document.getElementById('shareTicket')?.onclick==='function',{timeout:15000});
    pass('manual WhatsApp action available '+width,await page.locator('#shareTicket').isVisible());
    const saved=await api('/rest/v1/appointment_requests?select=id,user_id,clinic_id,slot_id,status,animal_id&slot_id=eq.'+slots[i].id,'GET',undefined,session.access_token);
    pass('appointment persisted to own local Supabase account '+width,saved.length===1&&saved[0].user_id===u.id&&saved[0].clinic_id===c.id&&saved[0].status==='requested');
    pass('booking permanently binds the correct owner-animal UUID '+width,saved[0].animal_id===registeredAnimal.id);
    pass('no mobile or tablet horizontal overflow '+width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
    pass('no uncaught booking application exceptions '+width,errors.length===0);
   }finally{await context.close()}
  }
  pass('zero hosted Supabase calls',productionRequests===0);
  console.log('FEATURE19 GENUINE BOOKING BROWSER TOTAL '+passed+' PASSED (synthetic local customers, clinics and appointments only)');
 }finally{await browser.close()}
})().catch(e=>{
 console.error('FAIL Feature19 booking '+String(e?.message||'Unknown').replace(/[A-Za-z0-9_-]{36,}/g,'[REDACTED]'));
 process.exitCode=1;
});
