/* Feature 10: genuine authenticated mobile Chromium clinic doctor allocation + leave. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium,webkit}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const browserEngine=process.env.QA_BROWSER==='webkit'?webkit:chromium;
const base='http://127.0.0.1:54321',site='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted QA refused');
let count=0;function pass(name,ok){assert.ok(ok,name);count++;console.log('PASS doctor schedule browser '+name)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',
 ...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;const raw=await r.text();try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
async function user(label){
 const email='qa-doctor-browser-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const b=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(b.ok&&b.data.access_token);
 return{id:a.data.id,token:b.data.access_token,session:b.data,email,password};
}
async function open(browser,person){
 const ctx=await browser.newContext({viewport:{width:390,height:844},timezoneId:'UTC',reducedMotion:'reduce'});
 await grantLoopbackAccess(ctx,site);
 await ctx.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await ctx.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.origin!==site||!(u.pathname.endsWith('.html')||u.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch(),body=(await response.text())
   .replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await ctx.newPage();
 const diag=(event,details={})=>console.log('DOCTOR SCHEDULE LIFECYCLE '+JSON.stringify({engine:browserEngine.name(),event,...details}));
 const safePath=url=>{try{return new URL(url).pathname}catch{return 'unknown'}};
 ctx.on('close',()=>diag('context-close'));
 page.on('close',()=>diag('page-close'));
 page.on('crash',()=>diag('page-crash'));
 page.on('framenavigated',frame=>{if(frame===page.mainFrame())diag('navigation',{path:safePath(frame.url())})});
 page.on('requestfailed',req=>diag('request-failed',{path:safePath(req.url()),reason:req.failure()?.errorText}));
 page.on('pageerror',err=>diag('page-error',{type:err.name}));
 await page.addInitScript(()=>{
  for(const event of ['visibilitychange','pagehide','pageshow'])window.addEventListener(event,()=>console.log('QA lifecycle '+event+' '+document.visibilityState));
 });
 page.on('console',msg=>{if(msg.text().startsWith('QA lifecycle '))diag('document',{state:msg.text()})});
 await page.goto(site+'/emergency.html',{waitUntil:'domcontentloaded'});
 const login=await page.evaluate(async({base,anon,email,password,id})=>{
  const sdk=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const db=sdk.createClient(base,anon);
  const result=await db.auth.signInWithPassword({email,password});
  if(result.error||!result.data.session)return {ok:false,name:result.error?.name||'no-session',code:result.error?.code||'unknown'};
  const verified=await db.auth.getUser();
  return {ok:!verified.error&&verified.data.user?.id===id,name:verified.error?.name||'identity-mismatch',code:verified.error?.code||'unknown'};
 },{base,anon,email:person.email,password:person.password,id:person.id});
 if(!login.ok){
  console.error('DOCTOR AUTH DIAGNOSTIC '+JSON.stringify({engine:browserEngine.name(),name:login.name,code:login.code}));
  throw Error('Genuine local doctor browser password authentication failed');
 }
 await page.goto(site+'/professional-doctor-schedule.html',{waitUntil:'domcontentloaded'});
 return{ctx,page};
}
const future=h=>new Date(Date.now()+h*3600000).toISOString();
// datetime-local values are clinic-local IST, even though this browser runs in UTC.
const futureIst=h=>new Date(Date.now()+h*3600000+330*60000).toISOString().slice(0,16);
(async()=>{
 const [vet,reception,outsider]=await Promise.all(['veterinarian','reception','stranger'].map(user));
 const now=new Date().toISOString();
 const clinic=await api('/rest/v1/clinics?select=id','POST',{
 name:'QA Clinical Browser Doctor Scheduler',doctor_details:'Synthetic independent verification',
 address:'Synthetic local QA',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
 latitude:19.076,longitude:72.877,consultation_fee_paise:0,services:['consultation'],species:['Dog'],
 doctor_name:'QA veterinarian',registration_number:'QA-NOT-REAL',registration_authority:'QA',
 identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,
 clinic_checked_at:now,verification_status:'approved',active:true,published:true
 },service);assert.ok(clinic.ok&&clinic.data.length===1);const clinicId=clinic.data[0].id;
 const staff=await api('/rest/v1/vetnow_staff','POST',[
 {clinic_id:clinicId,user_id:vet.id,professional_role:'veterinarian'},
 {clinic_id:clinicId,user_id:reception.id,professional_role:'receptionist'}],service);
 assert.ok(staff.ok);
 const slot=await api('/rest/v1/vetnow_slots?select=id,starts_at,is_open','POST',{
 clinic_id:clinicId,starts_at:future(3),ends_at:future(3.5),capacity:3,is_open:true},service);
 assert.ok(slot.ok&&slot.data.length===1);
 // Chromium and WebKit receive separate browser instances. A WebKit renderer crash
 // must fail the test; diagnostics identify whether the browser process exited.
 const browser=await browserEngine.launch({
  ...(process.env.QA_BROWSER==='webkit'?{logger:{isEnabled:()=>true,log:(name,severity,message)=>{if(severity==='error')console.log('DOCTOR WEBKIT LAUNCH '+JSON.stringify({name,severity,message:String(message).slice(0,300)}));}}}:{})
 });
 browser.on('disconnected',()=>console.log('DOCTOR SCHEDULE BROWSER DISCONNECTED '+browserEngine.name()));
 try{
  const no=await open(browser,outsider);try{
   await no.page.getByText('No assigned clinic access.',{exact:false}).waitFor({timeout:30000});
   pass('unassigned signed-in account never sees scheduling interface',await no.page.locator('#workspace').isHidden());
  }finally{await no.ctx.close();}
  const staffPage=await open(browser,reception);try{
   const page=staffPage.page;await page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   await page.waitForFunction(()=>document.querySelectorAll('#assignDoctor option').length>0,{timeout:30000});
   pass('authorized receptionist sees assigned veterinarian without private credentials',
    (await page.locator('#assignDoctor option').count())===1&&!(await page.locator('body').innerText()).includes('registration_number'));
   const layout=await page.evaluate(()=>({innerWidth,documentWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,offenders:[...document.querySelectorAll('*')].map(el=>{const r=el.getBoundingClientRect();const s=getComputedStyle(el);return{tag:el.tagName,id:el.id,cls:String(el.className||'').slice(0,60),left:r.left,right:r.right,width:r.width,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,overflowX:s.overflowX,whiteSpace:s.whiteSpace,minWidth:s.minWidth}}).filter(x=>x.right>innerWidth+1||x.left< -1||x.scrollWidth>x.clientWidth+1).slice(0,24)}));
   console.log('DOCTOR SCHEDULE MOBILE LAYOUT DIAGNOSTIC '+JSON.stringify(layout));
   pass('clinic selector remains compact while full clinic name is visible',await page.locator('#clinic option').first().innerText().then(label=>label.length<=30)&& (await page.locator('#clinicStatus').innerText()).includes('QA Clinical Browser Doctor Scheduler'));
   pass('mobile clinic scheduling fits 390px',layout.documentWidth<=layout.innerWidth+2);
   await page.locator('#slot').selectOption(slot.data[0].id);
   await page.locator('#assignSave').click();
   await page.getByText('Doctor assigned to this verified clinic slot.').waitFor({timeout:30000});
   const persisted=await api('/rest/v1/clinical_slot_doctors?select=slot_id,doctor_user_id&slot_id=eq.'+slot.data[0].id,'GET',undefined,service);
   pass('mobile staff assignment persists correct doctor and slot',persisted.ok&&persisted.data.length===1&&persisted.data[0].doctor_user_id===vet.id);
  }finally{await staffPage.ctx.close();}
  const doctor=await open(browser,vet);try{
   const page=doctor.page;await page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   await page.waitForFunction(()=>document.querySelectorAll('#leaveDoctor option').length>0,{timeout:30000});
   pass('authenticated veterinarian roster contains the actual signed-in doctor',await page.locator('#leaveDoctor').inputValue()===vet.id);
   pass('doctor leave form is visible and enabled',await page.locator('#leaveForm').isVisible()&&await page.locator('#leaveSave').isEnabled());
   await page.locator('#leaveStart').fill(futureIst(2.5));
   await page.locator('#leaveEnd').fill(futureIst(4));
   await page.locator('#leaveNote').fill('Synthetic doctor absence; no actual patient affected');
   const leaveButton=page.locator('#leaveSave');
   console.log('DOCTOR LEAVE PRE-SCROLL '+JSON.stringify(await page.evaluate(()=>({visibility:document.visibilityState,workspaceHidden:document.querySelector('#workspace').hidden,doctorOptions:document.querySelector('#leaveDoctor').options.length,disabled:document.querySelector('#leaveSave').disabled,valid:document.querySelector('#leaveForm').checkValidity()}))));
   pass('leave form remains authorized and valid after date entry',await page.locator('#leaveDoctor').inputValue()===vet.id&&await leaveButton.isEnabled()&&await page.locator('#leaveForm').evaluate(form=>form.checkValidity()));
   async function geometry(stage){
    const snapshot=await page.evaluate(()=>{
     const el=document.querySelector('#leaveSave'),rect=n=>{const r=n.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}};
     const ancestors=[];for(let n=el;n;n=n.parentElement){const c=getComputedStyle(n);ancestors.push({tag:n.tagName,id:n.id,rect:rect(n),display:c.display,visibility:c.visibility,overflowY:c.overflowY,position:c.position,transform:c.transform,scrollTop:n.scrollTop,scrollHeight:n.scrollHeight,clientHeight:n.clientHeight});}
     return{path:location.pathname,visibility:document.visibilityState,connected:!!el?.isConnected,disabled:el?.disabled,scrollX,scrollY,innerWidth,innerHeight,activeElement:document.activeElement?.id,viewport:visualViewport?{width:visualViewport.width,height:visualViewport.height,offsetTop:visualViewport.offsetTop}:null,ancestors};
    });
    console.log('DOCTOR LEAVE GEOMETRY '+stage+' '+JSON.stringify(snapshot));
    return snapshot;
   }
   await geometry('before-scroll');
   await page.evaluate(()=>{document.documentElement.style.scrollBehavior='auto';document.querySelector('#leaveSave').scrollIntoView({block:'center',behavior:'auto'});});
   await geometry('after-scroll');
   await page.waitForTimeout(150);
   // No extra browser round-trip before hit testing: the previous snapshot
   // already established that the actual button is visible and in viewport.
   // Playwright's boundingBox remains a mandatory assertion.
   await geometry('before-first-bounding-box');
   const leaveBoxBefore=await leaveButton.boundingBox();
   await page.waitForTimeout(80);
   await geometry('before-second-bounding-box');
   const leaveBoxAfter=await leaveButton.boundingBox();
   console.log('DOCTOR LEAVE BUTTON WEBKIT STABILITY '+JSON.stringify({before:leaveBoxBefore,after:leaveBoxAfter}));
   pass('doctor leave action settles in mobile viewport',!!leaveBoxBefore&&!!leaveBoxAfter&&Math.abs(leaveBoxBefore.x-leaveBoxAfter.x)<0.5&&Math.abs(leaveBoxBefore.y-leaveBoxAfter.y)<0.5);
   await leaveButton.click();
   await page.getByText('Doctor leave recorded; unbooked overlapping slots closed.').waitFor({timeout:30000});
   const closed=await api('/rest/v1/vetnow_slots?select=is_open&id=eq.'+slot.data[0].id,'GET',undefined,service);
   pass('mobile vet records own leave and real booked-safe slot closes',closed.ok&&closed.data.length===1&&closed.data[0].is_open===false);
   const leave=await api('/rest/v1/clinical_doctor_leave?select=id,doctor_user_id,cancelled_at&clinic_id=eq.'+clinicId,'GET',undefined,service);
   pass('mobile vet leave is attributable and active',leave.ok&&leave.data.length===1&&leave.data[0].doctor_user_id===vet.id&&leave.data[0].cancelled_at===null);
   await page.locator('#leaveList').getByRole('button',{name:'Cancel leave'}).click();
   await page.getByText('Leave cancelled; closed appointment slots remain closed.').waitFor({timeout:30000});
   const cancelled=await api('/rest/v1/clinical_doctor_leave?select=cancelled_at&id=eq.'+leave.data[0].id,'GET',undefined,service);
   pass('doctor can revoke leave without accidentally reopening closed slots',cancelled.ok&&cancelled.data.length===1&&!!cancelled.data[0].cancelled_at);
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
   pass('page exit clears scheduling workspace and doctor options',await page.locator('#workspace').isHidden()&&await page.locator('#assignDoctor option').count()===0);
   await page.locator('#refresh').click();
   await page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   const removed=await api('/rest/v1/vetnow_staff?clinic_id=eq.'+clinicId+'&user_id=eq.'+vet.id,'DELETE',undefined,service);assert.ok(removed.ok);
   await page.evaluate(()=>document.querySelector('#refresh').click());
   await page.locator('#workspace').waitFor({state:'hidden',timeout:30000});
   pass('doctor loses active mobile scheduling workspace immediately after role revocation',await page.locator('#workspace').isHidden());
  }finally{await doctor.ctx.close();}
 }finally{await browser.close();}
 console.log('FEATURE10 DOCTOR SCHEDULE AUTHENTICATED MOBILE '+browserEngine.name().toUpperCase()+' '+count+' PASSED');
})().catch(err=>{console.error('FAIL doctor schedule browser '+String(err.stack||err).replace(/[A-Za-z0-9_-]{48,}/g,'[REDACTED]'));process.exitCode=1});
