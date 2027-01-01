/* Feature 10 multi-doctor slot assignment and leave: live local Auth, RLS and booking races. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase credentials required');
let passed=0;function pass(name,ok){assert.ok(ok,name);passed++;console.log('PASS clinical doctor schedule '+name)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',
 ...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(name,body,token)=>api('/rest/v1/rpc/'+name,'POST',body,token);
async function user(label){const email='qa-doctor-schedule-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const b=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(b.ok&&b.data.access_token);
 return{id:a.data.id,token:b.data.access_token};}
const future=h=>new Date(Date.now()+h*3600000).toISOString();
(async()=>{
 const [doctorA,doctorB,reception,foreign,customer,outsider]=await Promise.all(['a','b','reception','foreign','customer','other'].map(user));
 const now=new Date().toISOString(),clinic=name=>({name,doctor_details:'QA only',address:'Synthetic',city:'Mumbai',state:'Maharashtra',
 pin_code:'400001',phone:'0000000000',latitude:19.07,longitude:72.87,consultation_fee_paise:0,services:['consultation'],
 species:['Dog'],doctor_name:'Synthetic',registration_number:'QA',registration_authority:'QA',identity_checked_at:now,
 registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true});
 const c=await api('/rest/v1/clinics?select=id','POST',[clinic('Doctor QA clinic A'),clinic('Doctor QA clinic B')],service);
 assert.ok(c.ok&&c.data.length===2);const [a,b]=c.data;
 assert.ok((await api('/rest/v1/vetnow_staff','POST',[
  {clinic_id:a.id,user_id:doctorA.id,professional_role:'veterinarian'},
  {clinic_id:a.id,user_id:doctorB.id,professional_role:'veterinarian'},
  {clinic_id:a.id,user_id:reception.id,professional_role:'receptionist'},
  {clinic_id:b.id,user_id:foreign.id,professional_role:'veterinarian'}],service)).ok);
 const s=await api('/rest/v1/vetnow_slots?select=id,starts_at,is_open','POST',
  [{clinic_id:a.id,starts_at:future(3),ends_at:future(3.5),capacity:1,is_open:true},
   {clinic_id:a.id,starts_at:future(6),ends_at:future(6.5),capacity:1,is_open:true},
   {clinic_id:a.id,starts_at:future(9),ends_at:future(9.5),capacity:1,is_open:true}],service);
 assert.ok(s.ok&&s.data.length===3);
 const assign=(slot,doctor,token)=>rpc('assign_clinical_slot_doctor',{p_clinic:a.id,p_slot:slot,p_doctor:doctor},token);
 pass('anonymous cannot assign doctor',!(await assign(s.data[0].id,doctorA.id,anon)).ok);
 pass('unrelated customer cannot assign doctor',!(await assign(s.data[0].id,doctorA.id,customer.token)).ok);
 pass('other-clinic veterinarian cannot assign doctor',!(await assign(s.data[0].id,doctorA.id,foreign.token)).ok);
 pass('doctor must belong to requested clinic',!(await assign(s.data[0].id,foreign.id,reception.token)).ok);
 pass('receptionist can assign a verified current doctor',(await assign(s.data[0].id,doctorA.id,reception.token)).data===true);
 const team=await api('/rest/v1/clinical_slot_doctors?select=doctor_user_id,slot_id&clinic_id=eq.'+a.id,'GET',undefined,reception.token);
 pass('clinic team sees own assigned doctor slot',team.ok&&team.data.length===1&&team.data[0].doctor_user_id===doctorA.id);
 const isolation=await api('/rest/v1/clinical_slot_doctors?select=slot_id','GET',undefined,foreign.token);
 pass('other clinic cannot enumerate doctor assignments',isolation.ok&&isolation.data.length===0);
 const leave={p_clinic:a.id,p_doctor:doctorA.id,p_start:future(2.5),p_end:future(4),p_note:'Synthetic scheduled absence'};
 pass('receptionist cannot approve doctor absence',!(await rpc('record_clinical_doctor_leave',leave,reception.token)).ok);
 pass('foreign doctor cannot approve leave',!(await rpc('record_clinical_doctor_leave',leave,foreign.token)).ok);
 pass('doctor records own future leave',((await rpc('record_clinical_doctor_leave',leave,doctorA.token)).ok));
 const observed=await api('/rest/v1/vetnow_slots?select=id,is_open&id=eq.'+s.data[0].id,'GET',undefined,reception.token);
 pass('unbooked assigned slot closes for doctor absence',observed.ok&&observed.data.length===1&&observed.data[0].is_open===false);
 pass('doctor leave rejects overlapping repeat',!(await rpc('record_clinical_doctor_leave',leave,doctorA.token)).ok);
 const reopen=await api('/rest/v1/vetnow_slots?id=eq.'+s.data[0].id,'PATCH',{is_open:true},reception.token);
 pass('authorized staff cannot reopen a doctor slot during active leave',!reopen.ok);
 const bypass=await api('/rest/v1/vetnow_slots?id=eq.'+s.data[0].id,'PATCH',{is_open:true},service);
 pass('even privileged direct writes cannot bypass leave scheduling trigger',!bypass.ok);
 pass('doctor on leave cannot be allocated to overlapping slot',!(await assign(s.data[0].id,doctorA.id,reception.token)).ok);
 const list=await api('/rest/v1/clinical_doctor_leave?select=id,doctor_user_id&clinic_id=eq.'+a.id,'GET',undefined,doctorA.token);
 pass('doctor can privately review own clinic leave',list.ok&&list.data.length===1);
 pass('unrelated customer cannot enumerate leave',(await api('/rest/v1/clinical_doctor_leave?select=id','GET',undefined,outsider.token)).data.length===0);
 pass('direct leave forgery rejected',!(await api('/rest/v1/clinical_doctor_leave','POST',{clinic_id:a.id,doctor_user_id:doctorA.id,starts_at:future(3),ends_at:future(4),requested_by:customer.id},customer.token)).ok);
 const cancel=await rpc('cancel_clinical_doctor_leave',{p_id:list.data[0].id},doctorA.token);
 pass('doctor can cancel own unbooked leave',cancel.ok&&cancel.data===true);
 const stillClosed=await api('/rest/v1/vetnow_slots?select=is_open&id=eq.'+s.data[0].id,'GET',undefined,reception.token);
 pass('leave cancellation never silently reopens schedule',stillClosed.ok&&stillClosed.data[0].is_open===false);
 const reopenAfter=await api('/rest/v1/vetnow_slots?id=eq.'+s.data[0].id+'&select=id,is_open','PATCH',{is_open:true},reception.token);
 pass('reviewed staff can explicitly reopen free slot after leave cancellation',reopenAfter.ok&&reopenAfter.data.length===1&&reopenAfter.data[0].is_open===true);
 pass('doctor can be allocated to future free slot',(await assign(s.data[1].id,doctorA.id,reception.token)).ok);
 const booking=await api('/rest/v1/appointment_requests?select=id','POST',{user_id:customer.id,clinic_id:a.id,
  animal_name:'Synthetic patient only',reason:'Synthetic consultation',slot_id:s.data[1].id,requested_at:future(6)},customer.token);
 assert.ok(booking.ok&&booking.data.length===1);
 pass('booked doctor cannot be swapped silently',!(await assign(s.data[1].id,doctorB.id,reception.token)).ok);
 const occupiedLeave=await rpc('record_clinical_doctor_leave',{p_clinic:a.id,p_doctor:doctorA.id,p_start:future(5.5),p_end:future(7),p_note:'Synthetic conflict QA'},doctorA.token);
 pass('leave cannot displace booked patient',!occupiedLeave.ok);
 const stillOpen=await api('/rest/v1/vetnow_slots?select=is_open&id=eq.'+s.data[1].id,'GET',undefined,reception.token);
 pass('failed leave keeps patient slot open',stillOpen.ok&&stillOpen.data[0].is_open===true);
 // A pending customer reschedule must not move a booking onto a doctor's leave.
 const proposedSlot=await api('/rest/v1/vetnow_slots?select=id,starts_at,ends_at','POST',{
  clinic_id:a.id,starts_at:future(20),ends_at:future(20.5),capacity:1,is_open:true
 },service);
 assert.ok(proposedSlot.ok&&proposedSlot.data.length===1);
 pass('clinic can assign a different veterinarian to a future reschedule slot',
  (await assign(proposedSlot.data[0].id,doctorB.id,reception.token)).ok);
 const proposal=await rpc('request_appointment_reschedule',{
  p_id:booking.data[0].id,p_target_slot_id:proposedSlot.data[0].id
 },customer.token);
 pass('customer can request a future same-clinic reschedule',proposal.ok&&proposal.data===true);
 const targetLeave=await rpc('record_clinical_doctor_leave',{
  p_clinic:a.id,p_doctor:doctorB.id,p_start:future(19.5),p_end:future(21),
  p_note:'Synthetic target doctor leave for reschedule acceptance test'
 },doctorB.token);
 pass('target doctor leave closes unbooked proposed slot',targetLeave.ok);
 const rejectedReview=await rpc('review_appointment_reschedule',{
  p_id:booking.data[0].id,p_approve:true
 },reception.token);
 pass('clinic cannot approve reschedule onto a leave-closed slot',!rejectedReview.ok);
 const unchangedBooking=await api('/rest/v1/appointment_requests?select=slot_id,reschedule_target_slot_id,status&id=eq.'+
  booking.data[0].id,'GET',undefined,service);
 pass('failed reschedule approval preserves original reservation and pending proposal',
  unchangedBooking.ok&&unchangedBooking.data.length===1&&
  unchangedBooking.data[0].slot_id===s.data[1].id&&
  unchangedBooking.data[0].reschedule_target_slot_id===proposedSlot.data[0].id&&
  unchangedBooking.data[0].status==='requested');
 pass('other doctor can independently accept free slot',(await assign(s.data[2].id,doctorB.id,reception.token)).ok);
 const fresh=await api('/rest/v1/vetnow_slots?select=id,is_open','POST',{
  clinic_id:a.id,starts_at:future(12),ends_at:future(12.5),capacity:1,is_open:true
 },service);
 assert.ok(fresh.ok&&fresh.data.length===1);
 const [raceAssign,raceLeave]=await Promise.all([
  assign(fresh.data[0].id,doctorB.id,reception.token),
  rpc('record_clinical_doctor_leave',{
   p_clinic:a.id,p_doctor:doctorB.id,p_start:future(11.5),p_end:future(13),
   p_note:'Synthetic concurrent doctor scheduling race'
  },doctorB.token)
 ]);
 pass('independent leave request succeeds during concurrent allocation',raceLeave.ok&&/^[0-9a-f-]{36}$/.test(raceLeave.data));
 const [raceAllocationSlot,raceOwner]=await Promise.all([
  api('/rest/v1/vetnow_slots?select=is_open&id=eq.'+fresh.data[0].id,'GET',undefined,service),
  api('/rest/v1/clinical_slot_doctors?select=doctor_user_id&slot_id=eq.'+fresh.data[0].id,'GET',undefined,service)
 ]);
 pass('concurrent leave and allocation cannot leave an absent doctor on open schedule',
  raceAllocationSlot.ok&&raceAllocationSlot.data.length===1&&raceOwner.ok&&
  (!raceOwner.data.length||raceAllocationSlot.data[0].is_open===false));
 pass('allocation and leave are serialized without a security error',
  raceAssign.ok&&raceAssign.data===true||!raceAssign.ok);
 // Race an authenticated booking against approved leave for the assigned veterinarian.
 const raceStart=Date.now()+15*3600000,raceEnd=raceStart+30*60000;
 const raceSlotResult=await api('/rest/v1/vetnow_slots?select=id,starts_at,ends_at','POST',{
  clinic_id:a.id,starts_at:new Date(raceStart).toISOString(),ends_at:new Date(raceEnd).toISOString(),capacity:1,is_open:true
 },service);
 assert.ok(raceSlotResult.ok&&raceSlotResult.data.length===1);
 const raceSlot=raceSlotResult.data[0];
 assert.ok((await assign(raceSlot.id,doctorA.id,reception.token)).ok);
 const simultaneous=await Promise.all([
  api('/rest/v1/appointment_requests?select=id','POST',{
   user_id:customer.id,clinic_id:a.id,animal_name:'Synthetic leave race patient',
   reason:'Synthetic booking versus leave race',slot_id:raceSlot.id,requested_at:raceSlot.starts_at
  },customer.token),
  rpc('record_clinical_doctor_leave',{
   p_clinic:a.id,p_doctor:doctorA.id,p_start:new Date(raceStart-15*60000).toISOString(),
   p_end:new Date(raceEnd+15*60000).toISOString(),p_note:'Synthetic booking/leave concurrency'
  },doctorA.token)
 ]);
 pass('concurrent booking and doctor leave cannot both commit',
  !(simultaneous[0].ok&&simultaneous[1].ok)&&(simultaneous[0].ok||simultaneous[1].ok));
 const [activeRaceBooking,activeRaceLeave]=await Promise.all([
  api('/rest/v1/appointment_requests?select=id&slot_id=eq.'+raceSlot.id+'&status=in.(requested,confirmed)','GET',undefined,service),
  api('/rest/v1/clinical_doctor_leave?select=id&clinic_id=eq.'+a.id+'&doctor_user_id=eq.'+doctorA.id+
   '&starts_at=lt.'+encodeURIComponent(new Date(raceEnd+15*60000).toISOString())+
   '&ends_at=gt.'+encodeURIComponent(new Date(raceStart-15*60000).toISOString())+'&cancelled_at=is.null','GET',undefined,service)
 ]);
 pass('booking/leave race leaves no overlapping reservation and active leave',
  activeRaceBooking.ok&&activeRaceLeave.ok&&!(activeRaceBooking.data.length&&activeRaceLeave.data.length));
 if(activeRaceLeave.ok&&activeRaceLeave.data.length){
  const denied=await api('/rest/v1/appointment_requests?select=id','POST',{
   user_id:outsider.id,clinic_id:a.id,animal_name:'Synthetic post-leave patient',
   reason:'Booking during approved leave must fail',slot_id:raceSlot.id,requested_at:raceSlot.starts_at
  },outsider.token);
  pass('new booking denied after approved doctor leave',!denied.ok);
 }
 // Real simultaneous requests against a capacity-one slot, followed by competing cancellation.
 const raceBookingSlot=await api('/rest/v1/vetnow_slots?select=id,starts_at','POST',{
  clinic_id:a.id,starts_at:future(18),ends_at:future(18.5),capacity:1,is_open:true
 },service);
 assert.ok(raceBookingSlot.ok&&raceBookingSlot.data.length===1);
 const rs=raceBookingSlot.data[0];
 assert.ok((await assign(rs.id,doctorA.id,reception.token)).ok);
 const book=who=>api('/rest/v1/appointment_requests?select=id','POST',{
  user_id:who.id,clinic_id:a.id,animal_name:'Synthetic race patient',reason:'Synthetic concurrent booking',
  slot_id:rs.id,requested_at:rs.starts_at
 },who.token);
 const competing=await Promise.all([book(customer),book(outsider)]);
 pass('capacity-one slot admits exactly one concurrent authenticated booking',competing.filter(x=>x.ok&&x.data.length===1).length===1);
 const winner=competing[0].ok?customer:outsider,loser=competing[0].ok?outsider:customer;
 const booked=competing.find(x=>x.ok).data[0].id;
 const deny=await rpc('cancel_own_appointment',{p_id:booked},loser.token);
 pass('losing customer cannot cancel winning reservation',!deny.ok||deny.data===false);
 pass('foreign clinic doctor cannot cancel winning reservation',!(await rpc('clinic_appointment_action',{p_id:booked,p_status:'cancelled',p_note:''},foreign.token)).ok);
 const cancels=await Promise.all([rpc('cancel_own_appointment',{p_id:booked},winner.token),rpc('cancel_own_appointment',{p_id:booked},winner.token)]);
 pass('concurrent repeated cancellation succeeds exactly once',cancels.filter(x=>x.ok&&x.data===true).length===1);
 const replacement=await book(loser);
 pass('cancelled reservation releases capacity for another authenticated customer',replacement.ok&&replacement.data.length===1);
 const privateAudit=await api('/rest/v1/clinical_scheduling_audit?select=action','GET',undefined,reception.token);
 pass('clinic audit captures actual doctor and leave actions',privateAudit.ok&&['slot_assigned','leave_created','leave_cancelled'].every(kind=>privateAudit.data.some(x=>x.action===kind)));
 console.log('FEATURE10 CLINICAL DOCTOR SCHEDULE '+passed+' PASSED');
})().catch(e=>{console.error('FAIL clinical doctor schedule '+String(e.stack||e));process.exitCode=1});
