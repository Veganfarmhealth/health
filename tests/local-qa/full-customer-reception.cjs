/* A continuous, authorized synthetic customer -> clinic -> reception journey.
 * Requires disposable local Supabase and Chromium. No hosted Supabase or mocks for DB/Auth/RPC.
 * Camera uses the manual entry path; actual camera hardware remains a separate acceptance gate.
 */
const assert=require("node:assert/strict"),{randomUUID}=require("node:crypto"),{chromium}=require("playwright");
const grantLoopbackAccess=require("./grant-loopback-access.cjs");
const apiBase="http://127.0.0.1:54321",app="http://127.0.0.1:4173";
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,"Disposable local Supabase keys required");
const plusHours=h=>new Date(Date.now()+h*3600000).toISOString();
const istDate=d=>new Date(new Date(d).getTime()+19800000).toISOString().slice(0,10);
let passed=0,prodRequests=0;
function pass(label,yes){assert.ok(yes,label);passed++;console.log("PASS continuous journey "+label)}
async function api(path,method="GET",body,token=anon){
 const r=await fetch(apiBase+path,{method,headers:{apikey:anon,Authorization:"Bearer "+token,
  Accept:"application/json",Prefer:"return=representation",...(body===undefined?{}:{"Content-Type":"application/json"})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;const raw=await r.text();try{data=JSON.parse(raw)}catch{}
 return{ok:r.ok,status:r.status,data};
}
async function person(label){
 const email="vfh-cross-"+label+"-"+randomUUID()+"@example.invalid",password=randomUUID()+randomUUID();
 const created=await api("/auth/v1/admin/users","POST",{email,password,email_confirm:true},service);
 assert.ok(created.ok,"Synthetic user created");
 const auth=await api("/auth/v1/token?grant_type=password","POST",{email,password});
 assert.ok(auth.ok&&auth.data?.access_token&&auth.data?.refresh_token,"Genuine GoTrue JWT issued");
 const check=await api("/auth/v1/user","GET",undefined,auth.data.access_token);
 pass(label+" independently authenticated",check.ok&&check.data?.id===created.data.id);
 return{id:created.data.id,token:auth.data.access_token,session:auth.data,email,password};
}
async function sessionPage(browser,identity,path){
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:"reduce"});
 await grantLoopbackAccess(context,app);
 await context.route("https://fkktmbffvwyhgcbppwtv.supabase.co/**",route=>{prodRequests++;return route.abort()});
 await context.route("**/*",async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==app||!(/\.(html|js)$/.test(u.pathname)))return route.continue();
  const response=await route.fetch(),body=(await response.text())
   .replaceAll("https://fkktmbffvwyhgcbppwtv.supabase.co",apiBase)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:u.pathname.endsWith(".js")?"application/javascript":"text/html"});
 });
 const page=await context.newPage();
 await page.goto(app+"/emergency.html",{waitUntil:"domcontentloaded"});
 await page.evaluate(async({apiBase,anon,email,password,id})=>{
  const {createClient}=await import("https://esm.sh/@supabase/supabase-js@2.121.0");
  const db=createClient(apiBase,anon);
  const r=await db.auth.signInWithPassword({email,password});
  if(r.error||!r.data.session)throw Error("Genuine browser sign-in failed: "+(r.error?.code||r.error?.name||"no-session"));
  const verified=await db.auth.getUser();
  if(verified.error||verified.data.user?.id!==id)throw Error("Browser identity verification failed");
 },{apiBase,anon,email:identity.email,password:identity.password,id:identity.id});
 await page.goto(app+path,{waitUntil:"domcontentloaded"});
 return{context,page};
}
(async()=>{
 const [customer,reception,foreign,other,vet]=await Promise.all(["customer","reception","foreign","other","vet"].map(person));
 const stamp=new Date().toISOString();
 const clinic=n=>({name:n,doctor_details:"Synthetic local clinic",address:"Synthetic Test Street",
 city:"Mumbai",state:"Maharashtra",pin_code:"400001",phone:"0000000000",
 latitude:19.0759,longitude:72.8777,consultation_fee_paise:125000,services:["consultation"],species:["Dog"],
 doctor_name:"Synthetic QA Vet",registration_number:"NOT-REAL-QA",registration_authority:"QA only",
 identity_checked_at:stamp,registration_checked_at:stamp,qualifications_checked_at:stamp,
 clinic_checked_at:stamp,verification_status:"approved",active:true,published:true});
 const clinics=await api("/rest/v1/clinics?select=*","POST",[clinic("Integrated Clinic A"),clinic("Isolated Clinic B")],service);
 assert.ok(clinics.ok&&clinics.data.length===2,"Synthetic clinics created");const [a,b]=clinics.data;
 const staff=await api("/rest/v1/vetnow_staff","POST",[
  {clinic_id:a.id,user_id:reception.id,professional_role:"receptionist"},
  {clinic_id:b.id,user_id:foreign.id,professional_role:"receptionist"},
  {clinic_id:a.id,user_id:vet.id,professional_role:"veterinarian"}],service);
 pass("Clinic permissions assigned in local database",staff.ok);
 const animal=await api("/rest/v1/customer_animals?select=*","POST",
  {user_id:customer.id,name:"Synthetic Rescue Dog",species:"Dog"},customer.token);
 assert.ok(animal.ok&&animal.data?.length===1,"Customer owns synthetic animal");
 const health=await api("/rest/v1/rpc/issue_animal_health_id","POST",{p_animal_id:animal.data[0].id},customer.token);
 pass("Animal Health ID issued to owner",health.ok&&/^VFH-[A-F0-9]{32}$/.test(health.data));
 const privateRead=await api("/rest/v1/animal_health_ids?select=health_id","GET",undefined,other.token);
 pass("Other customer cannot enumerate IDs",privateRead.ok&&privateRead.data.length===0);
 const start=plusHours(2),end=new Date(new Date(start).getTime()+1800000).toISOString();
 const slot=await api("/rest/v1/vetnow_slots?select=*","POST",
  {clinic_id:a.id,starts_at:start,ends_at:end,capacity:2,is_open:true},service);
 assert.ok(slot.ok&&slot.data.length===1,"Real near-term VetNow slot exists");
 const browser=await chromium.launch({headless:true});
 try{
  const own=await sessionPage(browser,customer,"/doctor.html?id="+encodeURIComponent(a.id));
  let qr,appointmentId;
  try{
   await own.page.locator("#profile").waitFor({state:"visible",timeout:35000});
   pass("Verified doctor found in authenticated profile",await own.page.locator("#verified").innerText().then(x=>x.includes("Verified")));
   await own.page.goto(app+"/appointment.html?clinic="+encodeURIComponent(a.id)+"&date="+istDate(start),{waitUntil:"domcontentloaded"});
   await own.page.locator("#details").waitFor({state:"visible",timeout:35000});
   await own.page.waitForFunction(id=>[...document.querySelectorAll("#when option")].some(o=>o.value===id),slot.data[0].id,{timeout:30000});
   await own.page.locator("#when").selectOption(slot.data[0].id);
   await own.page.locator("#animal").selectOption(animal.data[0].id);
   await own.page.locator("#reason").fill("Synthetic QA visit with no real treatment");
   pass("Booking and advance remain zero",(await own.page.locator("#bookingReview").innerText()).includes("Booking fee: ₹0 · Advance: ₹0"));
   await own.page.locator("#confirmReview").check();
   await own.page.locator("#submitBooking").click();
   await own.page.locator("#ticket").waitFor({state:"visible",timeout:35000});
   pass("Customer receives confirmation-request card",await own.page.locator("#ticket").isVisible());
   const booked=await api("/rest/v1/appointment_requests?select=id,user_id,status&slot_id=eq."+slot.data[0].id,"GET",undefined,customer.token);
   assert.ok(booked.ok&&booked.data?.length===1,"Single customer booking persisted");
   appointmentId=booked.data[0].id;
   pass("Booking remains customer-owned",booked.data[0].user_id===customer.id&&booked.data[0].status==="requested");
   const denied=await api("/rest/v1/rpc/clinic_appointment_action","POST",
    {p_id:appointmentId,p_status:"confirmed",p_note:""},foreign.token);
   pass("Different clinic cannot confirm booking",!denied.ok||denied.data!==true);
   const confirm=await api("/rest/v1/rpc/clinic_appointment_action","POST",
    {p_id:appointmentId,p_status:"confirmed",p_note:""},reception.token);
   pass("Assigned clinic confirms appointment",confirm.ok&&confirm.data===true);
   await own.page.goto(app+"/appointment-qr.html",{waitUntil:"domcontentloaded"});
   await own.page.locator("#panel").waitFor({state:"visible",timeout:35000});
   await own.page.locator("#generate").click();
   await own.page.locator("#ticket").waitFor({state:"visible",timeout:35000});
   qr=await own.page.locator("#code").inputValue();
   pass("Confirmed appointment issues genuine opaque QR",/^vfh-reception:v1:[a-f0-9]{48}$/.test(qr));
   pass("Customer QR interface fits mobile width",await own.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  }finally{await own.context.close()}
  const otherIssue=await api("/rest/v1/rpc/issue_reception_qr","POST",{p_appointment_id:appointmentId},other.token);
  pass("Unrelated customer cannot rotate appointment QR",!otherIssue.ok);
  const foreignRedeem=await api("/rest/v1/rpc/reception_check_in_qr","POST",{p_clinic_id:a.id,p_qr_payload:qr},foreign.token);
  pass("Cross-clinic QR redemption denied",!foreignRedeem.ok||foreignRedeem.data!==true);
  const rec=await sessionPage(browser,reception,"/professional-reception.html?clinic="+encodeURIComponent(a.id));
  try{
   await rec.page.locator("#panel").waitFor({state:"visible",timeout:35000});
   pass("Receptionist has authorized clinic reception interface",await rec.page.locator("#qrForm").isVisible());
   await rec.page.locator("#qrCode").fill(qr);
   await rec.page.locator("#qrRedeem").click();
   await rec.page.getByText("QR arrival recorded securely.").waitFor({timeout:35000});
   pass("Receptionist checks in customer with actual QR RPC",true);
   const checkins=await api("/rest/v1/reception_checkins?select=appointment_id","GET",undefined,reception.token);
   pass("Check-in recorded for original booking",checkins.ok&&checkins.data.some(x=>x.appointment_id===appointmentId));
   const replay=await api("/rest/v1/rpc/reception_check_in_qr","POST",{p_clinic_id:a.id,p_qr_payload:qr},reception.token);
   pass("QR replay rejected",!replay.ok||replay.data!==true);
  }finally{await rec.context.close()}
  // The same genuine customer/appointment/clinic fixture now continues all
  // the way into clinician-authored care and customer-visible permanent history.
  const patient=animal.data[0].id;
  const ownedBooking=await api("/rest/v1/appointment_requests?select=id,animal_id,status&id=eq."+appointmentId,
    "GET",undefined,customer.token);
  pass("Original patient UUID is permanently linked to checked-in booking",
    ownedBooking.ok&&ownedBooking.data.length===1&&ownedBooking.data[0].animal_id===patient);
  const queue=await api("/rest/v1/clinic_queue_entries?select=appointment_id,token_number,status&appointment_id=eq."+appointmentId,
    "GET",undefined,customer.token);
  pass("Customer's actual checked-in appointment has an owner-visible queue entry",
    queue.ok&&queue.data.length===1&&Number.isInteger(queue.data[0].token_number));
  const clinicalEntry={
    p_animal:patient,p_clinic:a.id,p_kind:"consultation",
    p_note:"Synthetic clinician-authored consultation recorded after verified QR reception",
    p_follow_up:plusHours(24)
  };
  const medication={
    p_animal:patient,p_clinic:a.id,
    p_medicine:"Synthetic veterinarian-labelled medicine — not treatment advice",
    p_directions:"Synthetic veterinarian-authored directions for isolated end-to-end acceptance only",
    p_cautions:"Synthetic test record only",p_follow_up:plusHours(24)
  };
  const unauthorizedBefore=await api("/rest/v1/rpc/record_veterinary_encounter","POST",clinicalEntry,vet.token);
  pass("Clinician cannot record appointment history without explicit owner consent",!unauthorizedBefore.ok);
  const ownerConsent=await api("/rest/v1/rpc/authorize_animal_clinical_care","POST",
    {p_animal:patient,p_clinic:a.id,p_hours:24},customer.token);
  pass("Customer explicitly authorizes current treating clinic",ownerConsent.ok&&!!ownerConsent.data);
  const consult=await api("/rest/v1/rpc/record_veterinary_encounter","POST",clinicalEntry,vet.token);
  pass("Assigned veterinarian records genuine consultation after QR check-in",consult.ok&&!!consult.data);
  const rx=await api("/rest/v1/rpc/issue_veterinary_prescription","POST",medication,vet.token);
  pass("Same veterinarian issues an immutable structured prescription under consent",rx.ok&&!!rx.data);
  const ownerTimeline=await api("/rest/v1/animal_clinical_timeline?select=id,encounter_kind,author_vet_id&animal_id=eq."+patient,
    "GET",undefined,customer.token);
  pass("Owner sees consultation and prescription on one real animal clinical timeline",
    ownerTimeline.ok&&ownerTimeline.data.length===2&&
    ownerTimeline.data.some(x=>x.encounter_kind==="consultation")&&
    ownerTimeline.data.some(x=>x.encounter_kind==="prescription"));
  const otherTimeline=await api("/rest/v1/animal_clinical_timeline?select=id&animal_id=eq."+patient,
    "GET",undefined,other.token);
  pass("Unrelated customer never sees private clinician-authored records",
    otherTimeline.ok&&otherTimeline.data.length===0);
  const customerHistory=await sessionPage(browser,customer,
    "/account.html?animal="+encodeURIComponent(patient)+"#appointments");
  try{
   await customerHistory.page.locator("#appointmentList .appointment-row").waitFor({state:"visible",timeout:35000});
   const history=await customerHistory.page.locator("#appointmentList").innerText();
   pass("Customer sees linked appointment, check-in and queue in authenticated history",
     history.includes("Checked in")&&history.includes("Queue token")&&history.includes("Integrated Clinic A"));
   pass("Customer history displays one appointment for the exact animal ID",
     await customerHistory.page.locator("#appointmentList .appointment-row").count()===1);
  }finally{await customerHistory.context.close()}
  const ownerMedical=await sessionPage(browser,customer,
    "/medical-timeline.html?animal="+encodeURIComponent(patient));
  try{
   await ownerMedical.page.locator("#panel").waitFor({state:"visible",timeout:35000});
   await ownerMedical.page.locator("#timeline").getByText("Synthetic clinician-authored consultation recorded after verified QR reception",
     {exact:false}).waitFor({timeout:35000});
   pass("Customer's medical timeline renders the genuine veterinarian consultation",true);
   await ownerMedical.page.locator("#prescriptions").getByText("Synthetic veterinarian-labelled medicine",
     {exact:false}).waitFor({timeout:35000});
   pass("Customer's medical timeline renders the same prescribed medicine",true);
  }finally{await ownerMedical.context.close()}
  const revoke=await api("/rest/v1/rpc/revoke_animal_clinical_care","POST",
    {p_consent:ownerConsent.data},customer.token);
  pass("Owner revokes clinician access after consultation",revoke.ok&&revoke.data===true);
  const revokedVet=await api("/rest/v1/animal_clinical_timeline?select=id&animal_id=eq."+patient,
    "GET",undefined,vet.token);
  pass("Revoked veterinarian's existing session immediately loses clinical read",
    revokedVet.ok&&revokedVet.data.length===0);
  const retained=await api("/rest/v1/animal_clinical_timeline?select=id&animal_id=eq."+patient,
    "GET",undefined,customer.token);
  pass("Owner retains both permanent records after revoking clinic consent",
    retained.ok&&retained.data.length===2);
  pass("No production Supabase requests",prodRequests===0);
  console.log("COMPLETE CUSTOMER TO CLINICAL HISTORY TOTAL "+passed+" PASSED; manual QR scanning only, physical camera certification pending");
 }finally{await browser.close()}
})().catch(e=>{console.error("FAIL continuous journey "+String(e.message||e).replace(/[a-f0-9]{48}/g,"[REDACTED]"));process.exitCode=1});
