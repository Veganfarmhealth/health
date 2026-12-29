/* Early Access A: genuinely concurrent owner cancellation and check-in guard.
 * Disposable local GoTrue and PostgREST; never use a hosted project.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted QA refused');
let count=0;const pass=(label,ok)=>{assert.ok(ok,label);count++;console.log('PASS early access A cancellation '+label)};
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',
 ...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return {ok:r.ok,status:r.status,data};
}
const rpc=(name,body,token)=>req('/rest/v1/rpc/'+name,'POST',body,token);
async function user(label){
 const email='qa-ea-cancel-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(a.ok,'Create disposable '+label);
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(s.ok&&s.data.access_token,'Authenticate '+label);
 return{id:a.data.id,token:s.data.access_token};
}
(async()=>{
 const [owner,other,staff]=await Promise.all(['owner','other','staff'].map(user));
 const now=new Date().toISOString();
 const clinic=await req('/rest/v1/clinics?select=id','POST',{
  name:'QA Early Access Cancellation',doctor_details:'Synthetic vet',address:'QA street',
  city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
  latitude:19.08,longitude:72.88,consultation_fee_paise:0,services:['consultation'],
  species:['Dog'],doctor_name:'Synthetic vet',registration_number:'EA-CANCEL-QA',
  registration_authority:'QA',identity_checked_at:now,registration_checked_at:now,
  qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',
  active:true,published:true},service);
 assert.ok(clinic.ok&&clinic.data.length===1);const cid=clinic.data[0].id;
 const assigned=await req('/rest/v1/vetnow_staff','POST',
  {clinic_id:cid,user_id:staff.id,professional_role:'receptionist'},service);
 assert.ok(assigned.ok);
 const hours=h=>new Date(Date.now()+h*3600000).toISOString();
 const slots=await req('/rest/v1/vetnow_slots?select=id,starts_at','POST',[
  {clinic_id:cid,starts_at:hours(3),ends_at:hours(3.5),capacity:4,is_open:true},
  {clinic_id:cid,starts_at:hours(5),ends_at:hours(5.5),capacity:4,is_open:true}
 ],service);
 assert.ok(slots.ok&&slots.data.length===2);
 const appointments=await req('/rest/v1/appointment_requests?select=id,status','POST',slots.data.map((s,i)=>({
  user_id:owner.id,clinic_id:cid,animal_name:'QA animal '+i,reason:'Synthetic QA',
  slot_id:s.id,requested_at:s.starts_at
 })),owner.token);
 assert.ok(appointments.ok&&appointments.data.length===2);
 const [pending,arrival]=appointments.data;
 pass('foreign account cannot cancel owner booking',
  (await rpc('cancel_own_appointment',{p_id:pending.id},other.token)).data===false);
 const results=await Promise.all(Array.from({length:8},()=>
  rpc('cancel_own_appointment',{p_id:pending.id},owner.token)));
 pass('eight concurrent cancellation requests yield one successful transition',
  results.every(x=>x.ok)&&results.filter(x=>x.data===true).length===1&&
  results.filter(x=>x.data===false).length===7);
 const state=await req('/rest/v1/appointment_requests?select=id,status&'+'id=eq.'+pending.id,'GET',undefined,owner.token);
 pass('owner cancellation persists exactly one terminal cancelled status',
  state.ok&&state.data.length===1&&state.data[0].status==='cancelled');
 const audit=await req('/rest/v1/appointment_events?select=event_kind,new_status&appointment_id=eq.'+pending.id,'GET',undefined,owner.token);
 pass('concurrent retries create exactly one cancelled status audit',
  audit.ok&&audit.data.filter(x=>x.new_status==='cancelled').length===1);
 const c=await rpc('clinic_appointment_action',{p_id:arrival.id,p_status:'confirmed',p_note:''},staff.token);
 assert.ok(c.ok&&c.data===true);
 const checked=await rpc('reception_check_in',{p_appointment_id:arrival.id,p_clinic_id:cid},staff.token);
 assert.ok(checked.ok&&checked.data===true);
 pass('checked-in appointment cannot be cancelled by customer even before appointment time',
  (await rpc('cancel_own_appointment',{p_id:arrival.id},owner.token)).data===false);
 const still=await req('/rest/v1/appointment_requests?select=status&id=eq.'+arrival.id,'GET',undefined,owner.token);
 pass('rejected cancellation preserves confirmed checked-in appointment',
  still.ok&&still.data.length===1&&still.data[0].status==='confirmed');
 const suspension=await req('/rest/v1/health_account_enforcements?on_conflict=user_id','POST',{
  user_id:owner.id,enforcement_status:'suspended',decided_by:staff.id,
  reason:'Synthetic QA enforcement for session gate',updated_at:new Date().toISOString()
 },service);
 assert.ok(suspension.ok,'Disposable account enforcement fixture');
 const banned=await rpc('cancel_own_appointment',{p_id:arrival.id},owner.token);
 pass('suspended account with existing JWT cannot invoke cancellation',
  !banned.ok||banned.data===false);
 console.log('EARLY ACCESS A CANCELLATION SECURITY TOTAL '+count+' PASSED');
})().catch(err=>{console.error('FAIL early access A cancellation '+String(err.stack||err).replace(/[A-Za-z0-9_-]{48,}/g,'[REDACTED]'));process.exitCode=1});
