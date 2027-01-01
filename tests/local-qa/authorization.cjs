/* Genuine local Supabase authorization suite. Local-only API, no mocked JWTs or API responses. */
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const host = 'http://127.0.0.1:54321';
const anon = process.env.QA_ANON_KEY;
const service = process.env.QA_SERVICE_KEY;
assert.ok(anon && service, 'Local Supabase API keys are required');
if (process.env.QA_PROJECT_URL && process.env.QA_PROJECT_URL !== host) throw Error('Nonlocal API refused');
let count=0;
function pass(name, condition) { assert.ok(condition, name); count++; console.log('PASS '+name); }
async function request(path, method='GET', data, token=anon, prefer='return=representation') {
 const headers={apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',Prefer:prefer};
 if(data!==undefined) headers['Content-Type']='application/json';
 const result=await fetch(host+path,{method,headers,...(data===undefined?{}:{body:JSON.stringify(data)})});
 let body=null;const txt=await result.text();
 if(txt) try {body=JSON.parse(txt)} catch {}
 return {ok:result.ok,status:result.status,body};
}
const db=(table,method='GET',data,token=anon,query='?select=*')=>request('/rest/v1/'+table+query,method,data,token);
const rpc=(name,args,token)=>request('/rest/v1/rpc/'+name,'POST',args,token);
const denied=(r)=>!r.ok||r.body===false;
function later(hours){return new Date(Date.now()+hours*3600000).toISOString()}
async function createUser(role,password){
 const email='vf-local-'+role+'-'+randomUUID()+'@example.com';
 const created=await request('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.equal(created.status,200,'create genuine local Auth user '+role);
 const signed=await request('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(signed.ok && signed.body.access_token,'real sign in '+role);
 const identity=await request('/auth/v1/user','GET',undefined,signed.body.access_token);
 assert.equal(identity.body.id,created.body.id);
 return {id:created.body.id,token:signed.body.access_token};
}
async function main(){
 const password=randomUUID()+randomUUID();
 const admin=await createUser('platform-admin',password);
 const owner=await createUser('clinic-owner',password);
 const manager=await createUser('clinic-admin',password);
 const vet=await createUser('veterinarian',password);
 const reception=await createUser('receptionist',password);
 const customer=await createUser('customer',password);
 const stranger=await createUser('unassigned-user',password);
 pass('Seven genuine Supabase Auth identities and sessions',true);
 const adminRole=await db('admin_users','POST',{user_id:admin.id},service);
 pass('Platform administrator application role',adminRole.status===201);
 const anonymousAdminPredicate=await rpc('is_health_admin',{});
 pass('Anonymous caller cannot execute legacy admin predicate',!anonymousAdminPredicate.ok);
 const authenticatedAdminPredicate=await rpc('is_health_admin',{},admin.token);
 const adminRoleRead=await db('admin_users','GET',undefined,service,'?select=user_id&user_id=eq.'+admin.id);
 console.log('B45 admin predicate diagnostic '+JSON.stringify({adminRoleReadStatus:adminRoleRead.status,adminRoleRows:adminRoleRead.body?.length,predicateStatus:authenticatedAdminPredicate.status,predicateBody:authenticatedAdminPredicate.body}));
 pass('Authenticated platform administrator can execute legacy admin predicate',authenticatedAdminPredicate.ok&&authenticatedAdminPredicate.body===true);
 const customerAdminPredicate=await rpc('is_health_admin',{},customer.token);
 pass('Authenticated non-admin receives false from legacy admin predicate',customerAdminPredicate.ok&&customerAdminPredicate.body===false);
 const approved=new Date().toISOString();
 const makeClinic=(name)=>({
   name,doctor_details:'Synthetic local QA only',address:'Synthetic Test Street',
   city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
   latitude:19.0759,longitude:72.8777,consultation_fee_paise:0,
   services:['consultation'],species:['Dog'],opening_hours:'By appointment',
   doctor_name:'Synthetic QA Veterinarian',registration_number:'QA-FAKE-REGISTRATION',
   registration_authority:'Synthetic QA only',identity_checked_at:approved,
   registration_checked_at:approved,qualifications_checked_at:approved,
   clinic_checked_at:approved,verification_status:'approved',active:true,published:true
 });
 const clinics=await db('clinics','POST',[makeClinic('SYNTHETIC QA Clinic A'),makeClinic('SYNTHETIC QA Clinic B')],service);
 pass('Two isolated synthetic clinics with publication requirements',clinics.status===201&&clinics.body.length===2);
 const [a,b]=clinics.body;
 const members=[
   {clinic_id:a.id,user_id:owner.id,professional_role:'clinic_owner'},
   {clinic_id:b.id,user_id:manager.id,professional_role:'clinic_administrator'},
   {clinic_id:a.id,user_id:vet.id,professional_role:'veterinarian'},
   {clinic_id:a.id,user_id:reception.id,professional_role:'receptionist'}
 ];
 const roles=await db('vetnow_staff','POST',members,service);
 pass('Real professional role assignments across two clinics',roles.status===201&&roles.body.length===4);
 const slots=[];
 for(let i=0;i<4;i++)slots.push({clinic_id:a.id,starts_at:later(48+i),ends_at:later(48.5+i),capacity:1,is_open:true});
 slots.push({clinic_id:b.id,starts_at:later(48),ends_at:later(48.5),capacity:1,is_open:true});
 const createdSlots=await db('vetnow_slots','POST',slots,service);
 pass('Synthetic VetNow slots with capacity one',createdSlots.status===201&&createdSlots.body.length===5);
 const [first,second,third,fourth,other]=createdSlots.body;
 const foreign=await db('vetnow_staff','GET',undefined,vet.token,'?select=user_id&clinic_id=eq.'+b.id);
 pass('Cross-clinic staff roster hidden',foreign.ok&&foreign.body.length===0);
 const adminRead=await db('clinics','GET',undefined,admin.token,'?select=id&published=eq.true');
 pass('Platform administrator sees local published clinics',adminRead.ok&&adminRead.body.length>=2);
 const attempted=await db('vetnow_slots','POST',{clinic_id:b.id,starts_at:later(90),ends_at:later(90.5),capacity:1},reception.token);
 pass('Receptionist denied inserting another clinic schedule',denied(attempted));
 const restricted=await db('vetnow_slots','POST',{clinic_id:a.id,starts_at:later(92),ends_at:later(92.5),capacity:1},stranger.token);
 pass('Unassigned user denied professional schedule mutation',denied(restricted));
 const ownPrefs=await db('professional_preferences','POST',{language:'hi',appointments:false},vet.token);
 pass('Veterinarian saves own Hindi notification preferences',ownPrefs.status===201);
 const peekPrefs=await db('professional_preferences','GET',undefined,stranger.token,'?select=*&user_id=eq.'+vet.id);
 pass('Other user cannot read professional preferences',peekPrefs.ok&&peekPrefs.body.length===0);
 const notification=await db('professional_notification_reads','POST',{clinic_id:a.id,event_key:'local-auth-test'},reception.token);
 pass('Assigned receptionist can mark clinic notification read',notification.status===201);
 const otherNotice=await db('professional_notification_reads','GET',undefined,manager.token,'?select=*&clinic_id=eq.'+a.id);
 pass('Cross-clinic notification reads isolated',otherNotice.ok&&otherNotice.body.length===0);
 const appt=await db('appointment_requests','POST',{user_id:customer.id,clinic_id:a.id,animal_name:'Synthetic Test Dog',reason:'Synthetic consultation only',slot_id:first.id,requested_at:first.starts_at},customer.token);
 pass('Customer books genuine appointment using free platform flow',appt.status===201&&appt.body.length===1);
 const id=appt.body[0].id;
 const otherUserRead=await db('appointment_requests','GET',undefined,stranger.token,'?select=id&id=eq.'+id);
 pass('Other customer cannot access patient appointment',otherUserRead.ok&&otherUserRead.body.length===0);
 const otherClinicRead=await db('appointment_requests','GET',undefined,manager.token,'?select=id&id=eq.'+id);
 pass('Clinic administrator cannot access another clinic appointment',otherClinicRead.ok&&otherClinicRead.body.length===0);
 const staffRead=await db('appointment_requests','GET',undefined,reception.token,'?select=id&id=eq.'+id);
 pass('Assigned receptionist reads own clinic appointment',staffRead.ok&&staffRead.body.length===1);
 const otherClinicAction=await rpc('clinic_appointment_action',{p_id:id,p_status:'confirmed',p_note:''},manager.token);
 pass('Other clinic cannot confirm appointment RPC',denied(otherClinicAction));
 const unauthCancel=await rpc('cancel_own_appointment',{p_id:id},stranger.token);
 pass('Other customer cannot cancel appointment RPC',denied(unauthCancel));
 const confirm=await rpc('clinic_appointment_action',{p_id:id,p_status:'confirmed',p_note:''},reception.token);
 pass('Authorized receptionist confirms appointment RPC',confirm.ok&&confirm.body===true);
 const requested=await rpc('request_appointment_reschedule',{p_id:id,p_target_slot_id:second.id},customer.token);
 pass('Owning customer requests reschedule RPC',requested.ok&&requested.body===true);
 const foreignReview=await rpc('review_appointment_reschedule',{p_id:id,p_approve:true},manager.token);
 pass('Another clinic cannot approve reschedule RPC',denied(foreignReview));
 const decline=await rpc('review_appointment_reschedule',{p_id:id,p_approve:false},reception.token);
 pass('Assigned professional rejects reschedule RPC',decline.ok&&decline.body===true);
 const again=await rpc('request_appointment_reschedule',{p_id:id,p_target_slot_id:second.id},customer.token);
 pass('Customer can request reschedule after rejection',again.ok&&again.body===true);
 const unauthorizedWithdraw=await rpc('withdraw_appointment_reschedule',{p_id:id},stranger.token);
 pass('Another customer cannot withdraw reschedule RPC',denied(unauthorizedWithdraw));
 const withdraw=await rpc('withdraw_appointment_reschedule',{p_id:id},customer.token);
 pass('Customer withdraws own reschedule RPC',withdraw.ok&&withdraw.body===true);
 const onceMore=await rpc('request_appointment_reschedule',{p_id:id,p_target_slot_id:second.id},customer.token);
 pass('Customer requests final reschedule',onceMore.ok&&onceMore.body===true);
 const approval=await rpc('review_appointment_reschedule',{p_id:id,p_approve:true},owner.token);
 pass('Clinic owner approves reschedule RPC',approval.ok&&approval.body===true);
 const moved=await db('appointment_requests','GET',undefined,customer.token,'?select=slot_id&id=eq.'+id);
 pass('Approved reschedule updates protected slot',moved.ok&&moved.body[0].slot_id===second.id);
 const cancel=await rpc('cancel_own_appointment',{p_id:id},customer.token);
 pass('Owning customer cancels appointment RPC',cancel.ok&&cancel.body===true);
 const terminalReopen=await rpc('clinic_appointment_action',{p_id:id,p_status:'confirmed',p_note:''},reception.token);
 pass('Feature18 clinic RPC cannot resurrect cancelled appointments',denied(terminalReopen));
 const terminalCompletion=await rpc('clinic_appointment_action',{p_id:id,p_status:'completed',p_note:''},owner.token);
 pass('Feature18 clinic RPC cannot complete cancelled appointments',denied(terminalCompletion));
 const forbiddenCancel=await rpc('cancel_own_appointment',{p_id:id},manager.token);
 pass('Other professional cannot cancel as customer',denied(forbiddenCancel));
 const payload=(who)=>({user_id:who.id,clinic_id:a.id,animal_name:'Synthetic Test Dog',reason:'Synthetic race test',slot_id:third.id,requested_at:third.starts_at});
 const races=await Promise.all([db('appointment_requests','POST',payload(customer),customer.token),db('appointment_requests','POST',payload(stranger),stranger.token)]);
 pass('Simultaneous capacity-one bookings yield exactly one success',races.filter(r=>r.status===201).length===1);
 const revocation=await db('vetnow_staff','DELETE',undefined,service,'?clinic_id=eq.'+a.id+'&user_id=eq.'+reception.id);
 pass('Revocation removes professional role immediately',revocation.ok);
 const priorSessionRead=await db('appointment_requests','GET',undefined,reception.token,'?select=id&clinic_id=eq.'+a.id);
 pass('Existing session loses appointment reads after revocation',priorSessionRead.ok&&priorSessionRead.body.length===0);
 const priorSessionWrite=await rpc('clinic_appointment_action',{p_id:races.find(r=>r.status===201).body[0].id,p_status:'confirmed',p_note:''},reception.token);
 pass('Existing session loses privileged appointment RPC after revocation',denied(priorSessionWrite));
 const notificationGone=await db('professional_notification_reads','GET',undefined,reception.token,'?select=event_key&clinic_id=eq.'+a.id);
 pass('Revoked receptionist loses notification access',notificationGone.ok&&notificationGone.body.length===0);
 console.log('AUTHORIZATION TEST TOTAL '+count+' PASSED (all identities and data local-only)');
}
main().catch(e=>{ console.error('FAIL '+String(e.message).replace(/[A-Za-z0-9_-]{30,}/g,'[REDACTED]'));process.exitCode=1 });
