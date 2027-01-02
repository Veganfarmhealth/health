/* Feature 11: genuine customer QR -> clinic receptionist browser workflow, local-only. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Local QA keys required');
let count=0;function pass(label,ok){assert.ok(ok,label);count++;console.log('PASS QR browser '+label)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data=null;try{data=JSON.parse(raw)}catch{}
 return {ok:r.ok,data,status:r.status};
}
const db=(table,method='GET',body,token=anon,q='?select=*')=>req('/rest/v1/'+table+q,method,body,token);
const rpc=(name,body,token)=>req('/rest/v1/rpc/'+name,'POST',body,token);
const future=h=>new Date(Date.now()+h*3600000).toISOString();
async function user(label){
 const email='reception-browser-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok,'Local user creation');
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok&&s.data?.access_token,'Local Auth login');
 return {id:u.data.id,email,password,session:s.data,token:s.data.access_token};
}
async function sessionPage(browser,user,path){
 const context=await browser.newContext({viewport:{width:390,height:844},permissions:[]});
 await grantLoopbackAccess(context,app);
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==app||!(u.pathname.endsWith('.html')||u.pathname.endsWith('/assets/auth-guard.js')))return route.continue();
  const response=await route.fetch(),html=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  await route.fulfill({response,body:html,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();await page.goto(app+'/professional-reception.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,email,password,id})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const client=createClient(base,anon);
  const login=await client.auth.signInWithPassword({email,password});
  if(login.error||!login.data.session)throw Error('Genuine browser Auth failed: '+(login.error?.code||login.error?.name||'no-session'));
  const verified=await client.auth.getUser();
  if(verified.error||verified.data.user?.id!==id)throw Error('Browser identity verification failed');
 },{base,anon,email:user.email,password:user.password,id:user.id});
 await page.goto(app+path,{waitUntil:'domcontentloaded'});
 return {context,page};
}
async function main(){
 const [owner,reception]=await Promise.all(['owner','reception'].map(user));
 const now=future(0);
 const clinic=await db('clinics','POST',{name:'SYNTHETIC QR BROWSER CLINIC',doctor_details:'Local browser fixture',address:'Synthetic street',
  city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.0759,longitude:72.8777,
  consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'Synthetic Vet',registration_number:'QA-ONLY',
  registration_authority:'QA',identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,
  clinic_checked_at:now,verification_status:'approved',active:true,published:true},service);
 assert.ok(clinic.ok&&clinic.data?.length===1,'Local clinic');const c=clinic.data[0];
 const assigned=await db('vetnow_staff','POST',{clinic_id:c.id,user_id:reception.id,professional_role:'receptionist'},service);assert.ok(assigned.ok,'Assign receptionist');
 const slot=await db('vetnow_slots','POST',{clinic_id:c.id,starts_at:future(2),ends_at:future(2.5),capacity:2,is_open:true},service);assert.ok(slot.ok,'Local slot');
 const a=await db('appointment_requests','POST',{user_id:owner.id,clinic_id:c.id,animal_name:'Synthetic dog',reason:'Browser QA only',
  slot_id:slot.data[0].id,requested_at:slot.data[0].starts_at},owner.token);assert.ok(a.ok,'Local appointment');
 const id=a.data[0].id;
 const confirmed=await rpc('clinic_appointment_action',{p_id:id,p_status:'confirmed',p_note:''},reception.token);
 assert.ok(confirmed.ok&&confirmed.data===true,'Confirm for QR');
 const browser=await chromium.launch({headless:true});
 try{
  const own=await sessionPage(browser,owner,'/appointment-qr.html');
  let code;
  try{
   await own.page.locator('#panel').waitFor({state:'visible',timeout:25000});
   pass('owner can see confirmed appointment QR option',await own.page.locator('#appointment option').count()===1);
   await own.page.locator('#generate').click();
   await own.page.locator('#ticket').waitFor({state:'visible',timeout:25000});
   code=await own.page.locator('#code').inputValue();
   pass('owner browser receives genuine short-lived QR code',/^vfh-reception:v1:[a-f0-9]{48}$/.test(code));
   await own.page.locator('#qrImage').waitFor({state:'visible',timeout:25000});
   pass('QR image renders for customer browser',await own.page.locator('#qrImage').getAttribute('src')!==null);
   pass('owner QR page has no horizontal mobile overflow',await own.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   await own.page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
   pass('page exit clears private QR and appointment choices',await own.page.locator('#panel').isHidden()&&await own.page.locator('#code').inputValue()===''&&await own.page.locator('#appointment option').count()===0);
  }finally{await own.context.close();}
  const rec=await sessionPage(browser,reception,'/professional-reception.html?clinic='+c.id);
  try{
   await rec.context.addInitScript(payload=>{
    window.__cameraStopped=false;
    window.BarcodeDetector=class{async detect(){return [{rawValue:payload}]}};
    const track={stop(){window.__cameraStopped=true}};
    const stream=new MediaStream();stream.getTracks=()=>[track];
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>stream}});
    HTMLMediaElement.prototype.play=()=>Promise.resolve();
    HTMLMediaElement.prototype.pause=()=>{};
   },code);
   await rec.page.reload({waitUntil:'domcontentloaded'});
   await rec.page.locator('#panel').waitFor({state:'visible',timeout:25000});
   pass('receptionist QR form is visible',await rec.page.locator('#qrForm').isVisible());
   await rec.page.evaluate(()=>{const original=navigator.mediaDevices.getUserMedia;window.__releaseCamera=null;navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{window.__releaseCamera=async()=>resolve(await original());});});
   await rec.page.locator('#startCamera').click();
   await rec.page.waitForFunction(()=>!!window.__releaseCamera);
   await rec.page.evaluate(()=>{window.dispatchEvent(new Event('pagehide'));window.__releaseCamera();});
   await rec.page.waitForFunction(()=>window.__cameraStopped===true);
   pass('late camera permission after pagehide stops stream without exposing preview',await rec.page.locator('#qrVideo').isHidden());
   await rec.page.reload({waitUntil:'domcontentloaded'});
   await rec.page.locator('#panel').waitFor({state:'visible',timeout:25000});
   // A delayed video.play() must not restore active scanner controls after exit.
   await rec.page.evaluate(()=>{
    window.__resolveVideoPlay=null;
    HTMLMediaElement.prototype.play=()=>new Promise(resolve=>{window.__resolveVideoPlay=resolve;});
   });
   await rec.page.locator('#startCamera').click();
   await rec.page.waitForFunction(()=>typeof window.__resolveVideoPlay==='function');
   await rec.page.evaluate(()=>{window.__cameraStopped=false;window.dispatchEvent(new Event('pagehide'));window.__resolveVideoPlay();});
   await rec.page.waitForFunction(()=>window.__cameraStopped===true);
   pass('late video playback cannot resurrect scanner controls after page exit',
    await rec.page.locator('#qrVideo').isHidden()&&await rec.page.locator('#stopCamera').isHidden()&&await rec.page.locator('#startCamera').isVisible());
   await rec.page.reload({waitUntil:'domcontentloaded'});
   await rec.page.locator('#panel').waitFor({state:'visible',timeout:25000});
   // Background tabs release camera immediately rather than continuing capture.
   await rec.page.evaluate(()=>{
    window.__cameraStopped=false;
    window.BarcodeDetector=class{async detect(){return []}};
   });
   await rec.page.locator('#startCamera').click();
   await rec.page.locator('#qrVideo').waitFor({state:'visible',timeout:10000});
   await rec.page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
    document.dispatchEvent(new Event('visibilitychange'));
   });
   await rec.page.waitForFunction(()=>window.__cameraStopped===true);
   pass('background tab stops camera and hides preview',
    await rec.page.locator('#qrVideo').isHidden()&&await rec.page.locator('#stopCamera').isHidden());
   await rec.page.reload({waitUntil:'domcontentloaded'});
   await rec.page.locator('#panel').waitFor({state:'visible',timeout:25000});
   await rec.page.locator('#startCamera').click();
   await rec.page.waitForFunction(()=>document.querySelector('#qrCode')?.value.startsWith('vfh-reception:v1:'),undefined,{timeout:8000});
   pass('camera QR scanner detects and validates token format',await rec.page.locator('#qrCode').inputValue()===code);
   pass('scanner stops camera stream after detection',await rec.page.evaluate(()=>window.__cameraStopped===true));
   await rec.page.locator('#qrRedeem').click();
   await rec.page.getByText('QR arrival recorded securely.').waitFor({timeout:25000});
   pass('genuine scanned-code manual fallback records arrival',true);
   const record=await db('reception_checkins','GET',undefined,reception.token,'?select=appointment_id&appointment_id=eq.'+id);
   pass('actual authorized clinic check-in exists',record.ok&&record.data.length===1);
   pass('reception QR page has no horizontal mobile overflow',await rec.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  }finally{await rec.context.close();}
 }finally{await browser.close();}
 console.log('FEATURE11 QR BROWSER TOTAL '+count+' PASSED: genuine local Supabase and Playwright');
}
main().catch(e=>{console.error('FAIL QR browser QA '+String(e?.message||'unknown').replace(/[a-f0-9]{48}/g,'[REDACTED]'));process.exitCode=1});
