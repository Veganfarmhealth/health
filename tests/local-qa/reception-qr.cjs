/* Feature 11 Stage 1B: server-authorized ephemeral QR issuance/redemption, disposable local Supabase only. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Only local Supabase keys are accepted');
let passed=0;
function pass(name,condition){assert.ok(condition,name);passed++;console.log('PASS reception QR '+name)}
async function call(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',
  Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data=null;try{data=JSON.parse(raw)}catch{}
 return {ok:r.ok,status:r.status,data};
}
const db=(name,method='GET',body,token=anon,q='?select=*')=>call('/rest/v1/'+name+q,method,body,token);
const rpc=(name,body,token=anon)=>call('/rest/v1/rpc/'+name,'POST',body,token);
async function user(label){
 const email='qa-qr-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await call('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(u.ok,'Local test identity created');
 const s=await call('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(s.ok&&s.data?.access_token,'Genuine local Auth issued a JWT');
 return {id:u.data.id,token:s.data.access_token};
}
function future(hours){return new Date(Date.now()+hours*3600000).toISOString()}
async function main(){
 const [customer,other,staff,foreign]=await Promise.all(['owner','non-owner','staff-a','staff-b'].map(user));
 const clinic=name=>({name,doctor_details:'Synthetic QA test',address:'Mock clinic only',city:'Mumbai',state:'Maharashtra',
  pin_code:'400001',phone:'0000000000',latitude:19.0759,longitude:72.8777,consultation_fee_paise:0,
  services:['consultation'],species:['Dog'],doctor_name:'Synthetic veterinarian',registration_number:'QA-ONLY',
  registration_authority:'QA testing',identity_checked_at:future(0),registration_checked_at:future(0),
  qualifications_checked_at:future(0),clinic_checked_at:future(0),verification_status:'approved',active:true,published:true});
 const c=await db('clinics','POST',[clinic('QR QA CLINIC A'),clinic('QR QA CLINIC B')],service);
 assert.ok(c.ok&&c.data?.length===2,'Synthetic clinics exist');const [a,b]=c.data;
 const assignments=await db('vetnow_staff','POST',[
  {clinic_id:a.id,user_id:staff.id,professional_role:'receptionist'},
  {clinic_id:b.id,user_id:foreign.id,professional_role:'receptionist'}],service);
 assert.ok(assignments.ok,'Isolated staff assignments');
 const slots=await db('vetnow_slots','POST',[2,2.5,3,3.5,4].map(h=>({
  clinic_id:a.id,starts_at:future(h),ends_at:future(h+0.25),capacity:10,is_open:true
 })),service);
 assert.ok(slots.ok&&slots.data.length===5,'Five isolated slots for replay and concurrency races');
 async function appointment(slot,name){
  const x=await db('appointment_requests','POST',{user_id:customer.id,clinic_id:a.id,animal_name:name,
   reason:'Synthetic test only',slot_id:slot.id,requested_at:slot.starts_at},customer.token);
  assert.ok(x.ok&&x.data.length===1,'Synthetic customer booking');
  return x.data[0].id;
 }
 const first=await appointment(slots.data[0],'Test animal 1');
 pass('QR cannot be generated for unconfirmed appointment',!(await rpc('issue_reception_qr',{p_appointment_id:first},customer.token)).ok);
 const confirmed=await rpc('clinic_appointment_action',{p_id:first,p_status:'confirmed',p_note:''},staff.token);
 assert.ok(confirmed.ok&&confirmed.data===true,'Clinic confirms booking');
 pass('anonymous account cannot create an appointment QR',!(await rpc('issue_reception_qr',{p_appointment_id:first})).ok);
 pass('different customer cannot issue appointment QR',!(await rpc('issue_reception_qr',{p_appointment_id:first},other.token)).ok);
 pass('receptionist cannot issue customer QR',!(await rpc('issue_reception_qr',{p_appointment_id:first},staff.token)).ok);
 const issued=await rpc('issue_reception_qr',{p_appointment_id:first},customer.token);
 pass('appointment owner receives opaque short-lived QR payload',issued.ok&&/^vfh-reception:v1:[0-9a-f]{48}$/.test(issued.data));
 const payload=issued.data;
 pass('customer cannot directly read private token table',!(await db('reception_qr_tokens','GET',undefined,customer.token)).ok);
 pass('receptionist cannot directly read token hashes',!(await db('reception_qr_tokens','GET',undefined,staff.token)).ok);
 pass('anonymous user cannot redeem QR',!(await rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:payload})).ok);
 pass('different-clinic staff cannot redeem QR',!(await rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:payload},foreign.token)).ok);
 const bad=await rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:'vfh-reception:v1:'+'0'.repeat(48)},staff.token);
 pass('forged QR token is rejected without check-in',bad.ok&&bad.data===false);
 const wrong=await rpc('reception_check_in_qr',{p_clinic_id:b.id,p_qr_payload:payload},foreign.token);
 pass('QR cannot be redeemed at another clinic',wrong.ok&&wrong.data===false);
 const changed=await rpc('issue_reception_qr',{p_appointment_id:first},customer.token);
 pass('new QR issue rotates old QR token',changed.ok&&changed.data!==payload);
 const old=await rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:payload},staff.token);
 pass('old rotated QR cannot be redeemed',old.ok&&old.data===false);
 const success=await rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:changed.data},staff.token);
 pass('assigned receptionist checks in genuine appointment QR',success.ok&&success.data===true);
 const replay=await rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:changed.data},staff.token);
 pass('consumed QR cannot be reused',replay.ok&&replay.data===false);
 const records=await db('reception_checkins','GET',undefined,staff.token,'?select=appointment_id,clinic_id&appointment_id=eq.'+first);
 pass('exactly one auditable appointment check-in exists',records.ok&&records.data.length===1);
 pass('checked-in appointment cannot issue further QR',!(await rpc('issue_reception_qr',{p_appointment_id:first},customer.token)).ok);
 const second=await appointment(slots.data[1],'Test animal 2');
 const confirm2=await rpc('clinic_appointment_action',{p_id:second,p_status:'confirmed',p_note:''},staff.token);
 assert.ok(confirm2.ok&&confirm2.data===true,'Second booking confirmed');
 const token2=await rpc('issue_reception_qr',{p_appointment_id:second},customer.token);
 assert.ok(token2.ok,'Second owner QR created');
 const manual=await rpc('reception_check_in',{p_appointment_id:second,p_clinic_id:a.id},staff.token);
 pass('manual fallback checks in an appointment with outstanding QR',manual.ok&&manual.data===true);
 const afterManual=await rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:token2.data},staff.token);
 pass('outstanding QR cannot report success after manual check-in',afterManual.ok&&afterManual.data===false);
 // Concurrent redemption: all scans carry the same valid token. Exactly one
 // may create a check-in; all replays must return false, not an idempotent success.
 const third=await appointment(slots.data[2],'Concurrent QR animal');
 assert.ok((await rpc('clinic_appointment_action',{p_id:third,p_status:'confirmed',p_note:''},staff.token)).ok);
 const token3=await rpc('issue_reception_qr',{p_appointment_id:third},customer.token);assert.ok(token3.ok);
 const races=await Promise.all(Array.from({length:8},()=>rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:token3.data},staff.token)));
 pass('eight concurrent QR scans produce exactly one success',races.filter(x=>x.ok&&x.data===true).length===1&&races.filter(x=>x.ok&&x.data===false).length===7);
 const thirdRows=await db('reception_checkins','GET',undefined,service,'?select=appointment_id&appointment_id=eq.'+third);
 pass('concurrent scans persist exactly one check-in',thirdRows.ok&&thirdRows.data.length===1);

 // Issuance and redemption acquire the same appointment lock. Either the old
 // token is consumed before rotation (new issuance fails), or rotation succeeds
 // first and the old token becomes invalid. A stale token must never win.
 const fourth=await appointment(slots.data[3],'Concurrent issue animal');
 assert.ok((await rpc('clinic_appointment_action',{p_id:fourth,p_status:'confirmed',p_note:''},staff.token)).ok);
 const original=await rpc('issue_reception_qr',{p_appointment_id:fourth},customer.token);assert.ok(original.ok);
 const [rotate,scan]=await Promise.all([
   rpc('issue_reception_qr',{p_appointment_id:fourth},customer.token),
   rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:original.data},staff.token)
 ]);
 const rotatedFirst=rotate.ok&&/^vfh-reception:v1:[a-f0-9]{48}$/.test(rotate.data)&&scan.ok&&scan.data===false;
 const scannedFirst=!rotate.ok&&scan.ok&&scan.data===true;
 pass('concurrent QR rotation and redemption have one valid serial order',rotatedFirst||scannedFirst);
 if(rotatedFirst){
  const stale=await rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:original.data},staff.token);
  pass('rotated original QR cannot check in',stale.ok&&stale.data===false);
  const fresh=await rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:rotate.data},staff.token);
  pass('new QR checks in once after concurrent rotation',fresh.ok&&fresh.data===true);
 }else{
  pass('consumed original cannot be issued again',!(await rpc('issue_reception_qr',{p_appointment_id:fourth},customer.token)).ok);
 }
 const fourthRows=await db('reception_checkins','GET',undefined,service,'?select=appointment_id&appointment_id=eq.'+fourth);
 pass('rotation race still produces exactly one check-in',fourthRows.ok&&fourthRows.data.length===1);

 // Revoke a staff member while a fifth appointment has a genuinely unused QR.
 const fifth=await appointment(slots.data[4],'Revocation QA animal');
 assert.ok((await rpc('clinic_appointment_action',{p_id:fifth,p_status:'confirmed',p_note:''},staff.token)).ok);
 const token5=await rpc('issue_reception_qr',{p_appointment_id:fifth},customer.token);assert.ok(token5.ok);
 const revoke=await db('vetnow_staff','DELETE',undefined,service,'?clinic_id=eq.'+a.id+'&user_id=eq.'+staff.id);
 assert.ok(revoke.ok,'Role revoked using local service-role fixture');
 pass('revoked receptionist denied redeeming genuinely unused QR with active JWT',!(await rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:token5.data},staff.token)).ok);
 const after=await db('reception_checkins','GET',undefined,service,'?select=appointment_id&appointment_id=eq.'+fifth);
 pass('revoked attempt never creates fifth appointment check-in',after.ok&&after.data.length===0);
 console.log('FEATURE11 QR TOTAL '+passed+' PASSED: local users, no production records');
}
main().catch(err=>{console.error('FAIL Feature11 QR: '+String(err?.message||'unknown').replace(/[a-f0-9]{48}/g,'[REDACTED]'));process.exitCode=1});
