/* Feature 11 Stage 1A: genuine local Supabase Auth/RLS + browser checks. No hosted DB or patient records. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const auth='http://127.0.0.1:54321',app='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Only local keys may be supplied');
let count=0;function pass(name,ok){assert.ok(ok,name);count++;console.log('PASS reception QA '+name)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(auth+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
  Accept:'application/json',Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const txt=await r.text();let data=null;try{data=txt?JSON.parse(txt):null}catch{}
 return {ok:r.ok,status:r.status,data};
}
async function user(label){
 const email='qa-reception-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(u.ok,'create local user');
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(s.ok&&s.data?.access_token,'get genuine local session');
 return {id:u.data.id,email,session:s.data,token:s.data.access_token};
}
const db=(table,method='GET',body,token=anon,query='?select=*')=>req('/rest/v1/'+table+query,method,body,token);
const rpc=(name,body,token)=>req('/rest/v1/rpc/'+name,'POST',body,token);
const denied=r=>!r.ok||r.data===false;
const future=h=>new Date(Date.now()+h*3600000).toISOString();
async function browserSession(browser,who,path){
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await grantLoopbackAccess(context,app);
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==app||!url.pathname.endsWith('.html'))return route.continue();
  const remote=await route.fetch(),html=(await remote.text())
   .replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',auth)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  await route.fulfill({response:remote,body:html,contentType:'text/html'});
 });
 const page=await context.newPage();
 // We do not test the login UI here: establish a genuine local signed-in SDK session
 // and then navigate the actual reception HTML with the user's real local JWT.
 await page.goto(app+'/professional-reception.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({auth,anon,session})=>{
  const sdk=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
  const client=sdk.createClient(auth,anon);
  const r=await client.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
  if(r.error||!r.data.session)throw Error('Real local Auth session not persisted');
 },{auth,anon,session:who.session});
 await page.goto(app+path,{waitUntil:'domcontentloaded'});
 return {context,page};
}
(async()=>{
 const [staff,foreign,customer,stranger,admin]=await Promise.all(
  ['staff-a','staff-b','customer','other-customer','admin'].map(user));
 const now=future(0);
 const clinicBody=name=>({name,doctor_details:'Synthetic QA only',address:'Test street',
  city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
  latitude:19.0759,longitude:72.8777,consultation_fee_paise:0,
  services:['consultation'],species:['Dog'],doctor_name:'Synthetic local veterinarian',
  registration_number:'QA-NOT-REAL',registration_authority:'Local QA',
  identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,
  clinic_checked_at:now,verification_status:'approved',active:true,published:true});
 const clinics=await db('clinics','POST',[clinicBody('RECEPTION QA A'),clinicBody('RECEPTION QA B')],service);
 assert.ok(clinics.ok&&clinics.data?.length===2,'create isolated clinics');
 const [a,b]=clinics.data;
 const members=await db('vetnow_staff','POST',[
  {clinic_id:a.id,user_id:staff.id,professional_role:'receptionist'},
  {clinic_id:b.id,user_id:foreign.id,professional_role:'receptionist'}],service);
 assert.ok(members.ok,'assign isolated clinic staff');
 const slots=await db('vetnow_slots','POST',[
  {clinic_id:a.id,starts_at:future(2),ends_at:future(2.5),capacity:10,is_open:true},
  {clinic_id:a.id,starts_at:future(3),ends_at:future(3.5),capacity:10,is_open:true},
  {clinic_id:a.id,starts_at:future(36),ends_at:future(36.5),capacity:10,is_open:true}
 ],service);
 assert.ok(slots.ok&&slots.data?.length===3,'create local slots');
 const [s1,s2,sFar]=slots.data;
 const makeRequest=async(slot,animal)=>{
  const r=await db('appointment_requests','POST',{user_id:customer.id,clinic_id:a.id,
   animal_name:animal,reason:'Local test, not a patient',slot_id:slot.id,requested_at:slot.starts_at},
   customer.token);assert.ok(r.ok,'create synthetic appointment');return r.data[0].id;
 };
 const one=await makeRequest(s1,'Synthetic dog A');
 const two=await makeRequest(s2,'Synthetic dog B');
 const far=await makeRequest(sFar,'Synthetic dog C');
 pass('customer cannot check in own appointment',denied(await rpc('reception_check_in',{p_appointment_id:one,p_clinic_id:a.id},customer.token)));
 pass('unassigned account cannot check in',denied(await rpc('reception_check_in',{p_appointment_id:one,p_clinic_id:a.id},stranger.token)));
 pass('cross-clinic receptionist denied',denied(await rpc('reception_check_in',{p_appointment_id:one,p_clinic_id:a.id},foreign.token)));
 pass('wrong clinic identifier denied',denied(await rpc('reception_check_in',{p_appointment_id:one,p_clinic_id:b.id},staff.token)));
 pass('pending appointment cannot be checked in',denied(await rpc('reception_check_in',{p_appointment_id:one,p_clinic_id:a.id},staff.token)));
 for(const id of [one,two,far]){
  const x=await rpc('clinic_appointment_action',{p_id:id,p_status:'confirmed',p_note:''},staff.token);
  assert.ok(x.ok&&x.data===true,'confirm local appointment');
 }
 pass('future appointment outside check-in window denied',denied(await rpc('reception_check_in',{p_appointment_id:far,p_clinic_id:a.id},staff.token)));
 const ok=await rpc('reception_check_in',{p_appointment_id:one,p_clinic_id:a.id},staff.token);
 pass('assigned receptionist checks in confirmed appointment',ok.ok&&ok.data===true);
 const again=await rpc('reception_check_in',{p_appointment_id:one,p_clinic_id:a.id},staff.token);
 pass('duplicate reception check-in is idempotent',again.ok&&again.data===true);
 const records=await db('reception_checkins','GET',undefined,staff.token,'?select=appointment_id,clinic_id&appointment_id=eq.'+one);
 pass('exactly one reception record exists',records.ok&&records.data.length===1&&records.data[0].clinic_id===a.id);
 const events=await db('appointment_events','GET',undefined,staff.token,'?select=id&appointment_id=eq.'+one+'&event_kind=eq.checked_in');
 pass('check-in event is audited once',events.ok&&events.data.length===1);
 const owner=await db('reception_checkins','GET',undefined,customer.token,'?select=appointment_id&appointment_id=eq.'+one);
 pass('owning customer sees own check-in',owner.ok&&owner.data.length===1);
 const no=await db('reception_checkins','GET',undefined,stranger.token,'?select=appointment_id&appointment_id=eq.'+one);
 pass('other customer cannot read check-in',no.ok&&no.data.length===0);
 const hidden=await db('reception_checkins','GET',undefined,foreign.token,'?select=appointment_id&appointment_id=eq.'+one);
 pass('other clinic staff cannot read check-in',hidden.ok&&hidden.data.length===0);
 const direct=await db('reception_checkins','POST',{appointment_id:two,clinic_id:a.id,checked_in_by:staff.id},staff.token);
 pass('direct reception write is prohibited',denied(direct));
 const adminRole=await db('admin_users','POST',{user_id:admin.id},service);
 assert.ok(adminRole.ok,'assign platform admin');
 const ad=await rpc('reception_check_in',{p_appointment_id:two,p_clinic_id:a.id},admin.token);
 pass('authorized platform admin can check in clinic appointment',ad.ok&&ad.data===true);

 const browser=await chromium.launch({headless:true});
 try{
  const r=await browserSession(browser,staff,'/professional-reception.html?clinic='+a.id);
  try{
   await r.page.locator('#panel').waitFor({state:'visible',timeout:25000});
   pass('reception mobile page authorizes assigned staff',await r.page.locator('#clinic option').count()===1);
   await r.page.locator('#appointmentId').fill(one);await r.page.locator('#lookupButton').click();
   await r.page.getByText('Appointment verified.').waitFor({timeout:25000});
   pass('reception lookup shows authorized existing arrival',await r.page.getByText(/Already checked in at/).isVisible());
   pass('reception has no horizontal mobile overflow',await r.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   const revoked=await db('vetnow_staff','DELETE',undefined,service,'?clinic_id=eq.'+a.id+'&user_id=eq.'+staff.id);
   assert.ok(revoked.ok,'revoke local receptionist');
   const fail=await rpc('reception_check_in',{p_appointment_id:two,p_clinic_id:a.id},staff.token);
   pass('existing receptionist session loses check-in RPC on revocation',denied(fail));
   await r.page.reload({waitUntil:'domcontentloaded'});
   await r.page.getByText(/No clinic reception permissions assigned/).waitFor({timeout:25000});
   pass('revoked session loses reception UI',!(await r.page.locator('#panel').isVisible()));
  }finally{await r.context.close();}
  const guest=await browserSession(browser,stranger,'/professional-reception.html?clinic='+a.id);
  try{
   await guest.page.getByText(/No clinic reception permissions assigned/).waitFor({timeout:25000});
   pass('unassigned mobile browser cannot view reception',!(await guest.page.locator('#panel').isVisible()));
  }finally{await guest.context.close();}
 }finally{await browser.close();}
 console.log('FEATURE11 RECEPTION TOTAL '+count+' PASSED: isolated local users and clinics only');
})().catch(error=>{
 console.error('FAIL reception QA: '+String(error?.message||'unknown').replace(/[A-Za-z0-9_-]{30,}/g,'[REDACTED]'));
 process.exitCode=1;
});
