/* A-11 private no-show accountability: disposable local JWT test only. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Refusing hosted QA');
let passed=0;function pass(label,condition){assert.ok(condition,label);console.log('PASS A11 accountability '+label);passed++}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){
 const email='qa-no-show-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok,'create '+label);
 const login=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(login.ok&&login.data?.access_token);
 return{id:u.data.id,email,password,token:login.data.access_token};
}
(async()=>{
 const [owner,outsider,clinicStaff,reviewer]=await Promise.all(['owner','outsider','staff','reviewer'].map(user));
 const admin=await req('/rest/v1/admin_users','POST',{user_id:reviewer.id},service);assert.ok(admin.ok);
 await upgradeToAal2(reviewer,anon);
 const now=new Date().toISOString();
 const clinic=await req('/rest/v1/clinics?select=id','POST',{
 name:'Synthetic A11 Accountability Clinic',doctor_details:'QA only',address:'Fake QA Avenue',
 city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
 latitude:19.076,longitude:72.877,consultation_fee_paise:0,services:['consultation'],
 species:['Dog'],doctor_name:'Synthetic doctor',registration_number:'QA-NOT-REAL',
 registration_authority:'Synthetic Council',identity_checked_at:now,registration_checked_at:now,
 qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true},service);
 assert.ok(clinic.ok&&clinic.data?.length===1,JSON.stringify(clinic.data));const clinicId=clinic.data[0].id;
 // Exercise the REAL booking and appointment status RPCs using individual JWTs,
 // rather than bypassing their existing security triggers with a historical fixture.
 const animal=await req('/rest/v1/customer_animals?select=id','POST',{name:'Synthetic patient',species:'Dog'},owner.token);
 assert.ok(animal.ok&&animal.data?.length===1,JSON.stringify(animal.data));
 const startMs=Date.now()+15000;
 const slot=await req('/rest/v1/vetnow_slots?select=id','POST',{
 clinic_id:clinicId,starts_at:new Date(startMs).toISOString(),
 ends_at:new Date(startMs+1800000).toISOString(),capacity:3,is_open:true},service);
 assert.ok(slot.ok&&slot.data?.length===1,JSON.stringify(slot.data));
 const appointment=await req('/rest/v1/appointment_requests?select=id','POST',{
 user_id:owner.id,clinic_id:clinicId,slot_id:slot.data[0].id,animal_id:animal.data[0].id,
 animal_name:'Synthetic patient',reason:'Synthetic visit accountability exercise',
 requested_at:new Date(startMs).toISOString()},owner.token);
 assert.ok(appointment.ok&&appointment.data?.length===1,JSON.stringify(appointment.data));
 const appointmentId=appointment.data[0].id;
 const member=await req('/rest/v1/vetnow_staff','POST',{clinic_id:clinicId,user_id:clinicStaff.id,professional_role:'clinic_administrator'},service);
 assert.ok(member.ok,'synthetic clinic staff fixture');
 const confirmed=await rpc('clinic_appointment_action',{p_id:appointmentId,p_status:'confirmed',p_note:'Synthetic appointment confirmation'},clinicStaff.token);
 assert.ok(confirmed.ok&&confirmed.data===true,JSON.stringify(confirmed.data));
 const wait=Math.max(0,startMs-Date.now()+250);
 if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
 const noShow=await rpc('clinic_appointment_action',{p_id:appointmentId,p_status:'no_show',p_note:'Synthetic customer attendance not confirmed'},clinicStaff.token);
 assert.ok(noShow.ok&&noShow.data===true,JSON.stringify(noShow.data));
 const args={p_appointment:appointmentId,p_reason:'Synthetic signed attendance log indicates possible no-show; needs review.'};
 pass('anonymous cannot report',!(await rpc('vfh_report_appointment_no_show',args,anon)).ok);
 pass('unrelated account cannot report',!(await rpc('vfh_report_appointment_no_show',args,outsider.token)).ok);
 pass('clinic staff can submit evidence for past no-show',(await rpc('vfh_report_appointment_no_show',args,clinicStaff.token)).data===true);
 pass('repeat reporting is idempotently rejected',(await rpc('vfh_report_appointment_no_show',args,clinicStaff.token)).data===false);
 const queue=await rpc('vfh_admin_appointment_accountability_queue',{},reviewer.token);
 pass('independent administrator sees reported case',queue.ok&&queue.data?.some(c=>c.appointment_id===appointmentId&&c.state==='pending'));
 const outsiderQueue=await rpc('vfh_admin_appointment_accountability_queue',{},outsider.token);
 pass('unrelated account cannot enumerate independent review queue',!outsiderQueue.ok||outsiderQueue.data?.length===0);
 const list=await rpc('vfh_my_appointment_accountability',{},owner.token);
 pass('customer sees own reported case',list.ok&&list.data?.some(a=>a.appointment_id===appointmentId&&a.state==='pending'));
 pass('outsider cannot enumerate cases',(await rpc('vfh_my_appointment_accountability',{},outsider.token)).data?.length===0);
 pass('direct private row access rejected',!(await req('/rest/v1/vfh_appointment_accountability?select=*','GET',undefined,owner.token)).ok);
 const dispute={p_appointment:appointmentId,p_statement:'Synthetic owner contests attendance; supporting records must be reviewed.'};
 pass('outsider cannot dispute',!(await rpc('vfh_dispute_appointment_no_show',dispute,outsider.token)).data);
 pass('owner can submit independent dispute',(await rpc('vfh_dispute_appointment_no_show',dispute,owner.token)).data===true);
 const disputedQueue=await rpc('vfh_admin_appointment_accountability_queue',{},reviewer.token);
 pass('administrator sees customer dispute explanation',disputedQueue.ok&&disputedQueue.data?.some(c=>c.appointment_id===appointmentId&&c.state==='disputed'&&c.customer_statement===dispute.p_statement));
 pass('duplicate dispute blocked',(await rpc('vfh_dispute_appointment_no_show',dispute,owner.token)).data===false);
 pass('staff cannot independently decide',!(await rpc('vfh_review_appointment_no_show',{p_appointment:appointmentId,p_confirm:true,p_note:'Unverified decision must never be allowed'},clinicStaff.token)).ok);
 pass('independent administrator may dismiss disputed report',(await rpc('vfh_review_appointment_no_show',{p_appointment:appointmentId,p_confirm:false,p_note:'Synthetic review finds no independent attendance evidence'},reviewer.token)).data===true);
 pass('review is final',(await rpc('vfh_review_appointment_no_show',{p_appointment:appointmentId,p_confirm:true,p_note:'Attempt to reverse an independently decided case'},reviewer.token)).data===false);
 const after=await rpc('vfh_my_appointment_accountability',{},owner.token);
 pass('owner can see final dismissal',after.ok&&after.data?.some(a=>a.appointment_id===appointmentId&&a.state==='dismissed'));
 const finalQueue=await rpc('vfh_admin_appointment_accountability_queue',{},reviewer.token);
 pass('final review disappears from pending administrator queue',finalQueue.ok&&!finalQueue.data?.some(c=>c.appointment_id===appointmentId));
 console.log('A11 ACCOUNTABILITY QA '+passed+' PASSED, no real hosted accounts or appointments');
})().catch(e=>{console.error('FAIL A11 ACCOUNTABILITY '+String(e.stack||e));process.exitCode=1});
