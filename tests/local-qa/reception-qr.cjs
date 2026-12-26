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
 const slots=await db('vetnow_slots','POST',[{clinic_id:a.id,starts_at:future(2),ends_at:future(2.5),capacity:10,is_open:true},
  {clinic_id:a.id,starts_at:future(3),ends_at:future(3.5),capacity:10,is_open:true}],service);
 assert.ok(slots.ok&&slots.data.length===2,'Two synthetic slots');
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
 const revoke=await db('vetnow_staff','DELETE',undefined,service,'?clinic_id=eq.'+a.id+'&user_id=eq.'+staff.id);
 assert.ok(revoke.ok,'Role revoked using local service-role fixture');
 pass('revoked receptionist cannot redeem QR with existing session',!(await rpc('reception_check_in_qr',{p_clinic_id:a.id,p_qr_payload:token2.data},staff.token)).ok);
 const after=await db('reception_checkins','GET',undefined,service,'?select=appointment_id&appointment_id=eq.'+second);
 pass('revoked attempt did not create an additional check-in',after.ok&&after.data.length===1);
 console.log('FEATURE11 QR TOTAL '+passed+' PASSED: local users, no production records');
}
main().catch(err=>{console.error('FAIL Feature11 QR: '+String(err?.message||'unknown').replace(/[a-f0-9]{48}/g,'[REDACTED]'));process.exitCode=1});
