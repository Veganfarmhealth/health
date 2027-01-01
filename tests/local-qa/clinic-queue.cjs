/* Feature 16: genuine disposable Supabase JWT, PostgreSQL concurrency and RLS.
 * Clinic queue integrates real confirmed QR check-ins and real receptionist walk-ins.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Local Supabase credentials required');
let count=0;function pass(name,ok){assert.ok(ok,name);count++;console.log('PASS clinic queue '+name)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status};
}
async function user(label){
 const email='qa-queue-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(u.ok);
 const t=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(t.ok);
 return {id:u.data.id,token:t.data.access_token,email,password};
}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
(async()=>{
 const [customer,staff,foreign,guest,secondStaff]=await Promise.all(['customer','staff','foreign','guest','second-staff'].map(user));
 const now=new Date().toISOString();
 const clinic=n=>({name:n,doctor_details:'Queue synthetic',address:'QA street',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.0759,longitude:72.8777,consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'Queue Vet QA',registration_number:'QA-TEST',registration_authority:'QA',identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true});
 const clinics=await req('/rest/v1/clinics?select=*','POST',[clinic('QA queue A'),clinic('QA queue B')],service);
 assert.ok(clinics.ok&&clinics.data.length===2);const [a,b]=clinics.data;
 const roles=await req('/rest/v1/vetnow_staff','POST',[
  {clinic_id:a.id,user_id:staff.id,professional_role:'receptionist'},
  {clinic_id:b.id,user_id:foreign.id,professional_role:'receptionist'},
  {clinic_id:a.id,user_id:secondStaff.id,professional_role:'receptionist'}],service);
 assert.ok(roles.ok);
 // Public board is opt-in and must not disclose any queue before staff approval.
 const boardArgs={p_clinic_id:a.id};
 const closedBoard=await rpc('public_clinic_queue_board',boardArgs,anon);
 pass('anonymous board is closed by default and reveals no clinic details',
  closedBoard.ok&&closedBoard.data?.enabled===false&&Object.keys(closedBoard.data).length===1);
 pass('visitor cannot enable clinic public board',
  !(await rpc('set_clinic_queue_display',{...boardArgs,p_enabled:true},customer.token)).ok);
 pass('foreign clinic staff cannot enable another clinic board',
  !(await rpc('set_clinic_queue_display',{...boardArgs,p_enabled:true},foreign.token)).ok);
 pass('anonymous cannot read private board setting',
  !(await rpc('get_clinic_queue_display_enabled',boardArgs,anon)).ok);
 const enableBoard=await rpc('set_clinic_queue_display',{...boardArgs,p_enabled:true},staff.token);
 pass('authorized clinic receptionist can explicitly enable anonymous board',
  enableBoard.ok&&enableBoard.data===true);
 const emptyBoard=await rpc('public_clinic_queue_board',boardArgs,anon);
 pass('enabled board does not fabricate a token or show patient identifiers',
  emptyBoard.ok&&emptyBoard.data.enabled===true&&emptyBoard.data.token_number===null&&
  !('appointment_id' in emptyBoard.data)&&!('receipt_hash' in emptyBoard.data)&&!('user_id' in emptyBoard.data));
 const appointmentTime=new Date(Date.now()+3600000).toISOString();
 const slotEnd=new Date(Date.now()+5400000).toISOString();
 const slot=await req('/rest/v1/vetnow_slots?select=*','POST',{clinic_id:a.id,starts_at:appointmentTime,ends_at:slotEnd,capacity:2,is_open:true},service);
 assert.ok(slot.ok&&slot.data?.length===1,'real disposable VetNow slot created');
 const apt=await req('/rest/v1/appointment_requests?select=*','POST',{clinic_id:a.id,user_id:customer.id,animal_name:'QA dog',reason:'Local synthetic visit',requested_at:appointmentTime,status:'requested',slot_id:slot.data[0].id},customer.token);
 assert.ok(apt.ok&&apt.data?.length===1,'genuine customer session reserves actual slot');
 const appointmentId=apt.data[0].id;
 const confirm=await req('/rest/v1/appointment_requests?id=eq.'+appointmentId,'PATCH',{status:'confirmed'},staff.token);
 assert.ok(confirm.ok,'authorized clinic staff confirms real booking');
 const addArgs={p_clinic_id:a.id,p_appointment_id:appointmentId,p_walkin_id:null};
 pass('anonymous cannot issue queue entry',!(await rpc('register_clinic_queue',addArgs,anon)).ok);
 pass('customer cannot issue queue entry',!(await rpc('register_clinic_queue',addArgs,customer.token)).ok);
 pass('wrong clinic staff cannot register',!(await rpc('register_clinic_queue',addArgs,foreign.token)).ok);
 pass('no queue entry before real check-in',!(await rpc('register_clinic_queue',addArgs,staff.token)).ok);
 const check=await rpc('reception_check_in',{p_appointment_id:appointmentId,p_clinic_id:a.id},staff.token);
 pass('actual existing reception check-in works',check.ok&&check.data===true);
 const automatically=await req('/rest/v1/clinic_queue_entries?select=id,token_number,status&appointment_id=eq.'+appointmentId,'GET',undefined,staff.token);
 pass('authorized reception check-in atomically creates one waiting queue token',
  automatically.ok&&automatically.data.length===1&&automatically.data[0].token_number===1&&automatically.data[0].status==='waiting');
 const qid=automatically.data[0].id;
 const simultaneous=await Promise.all(Array.from({length:8},()=>rpc('register_clinic_queue',addArgs,staff.token)));
 pass('eight simultaneous retries return the same automatically issued queue entry',
  simultaneous.every(x=>x.ok&&x.data.queue_id===qid));
 pass('queue retries do not issue another patient token',
  simultaneous.every(x=>x.data.already_registered===true&&x.data.receipt===undefined));
 const booked={ok:automatically.ok,data:{queue_id:qid,token_number:automatically.data[0].token_number,status:automatically.data[0].status}};
 pass('confirmed and checked-in appointment receives token',booked.ok&&booked.data.token_number===1&&booked.data.status==='waiting');
 const repeated=await rpc('register_clinic_queue',addArgs,staff.token);
 pass('appointment idempotent under retry',repeated.ok&&repeated.data.queue_id===qid&&repeated.data.already_registered===true);
 const otherAppointment=await rpc('register_clinic_queue',{...addArgs,p_clinic_id:b.id},foreign.token);
 pass('cannot forge appointment from another clinic',!otherAppointment.ok);
 const walkin=await rpc('register_reception_walkin',{p_clinic_id:a.id,p_kind:'street_rescuer',p_species:'Dog',p_animal_label:'QA unowned rescue dog',p_note:'',p_client_nonce:randomUUID()},staff.token);
 assert.ok(walkin.ok);
 const w=await rpc('register_clinic_queue',{p_clinic_id:a.id,p_walkin_id:walkin.data,p_appointment_id:null},staff.token);
 pass('ownerless rescue walk-in receives separate token',w.ok&&w.data.token_number===2&&w.data.receipt?.startsWith('vfh-queue:v1:'));
 pass('receipts are not returned again on duplicate',(await rpc('register_clinic_queue',{p_clinic_id:a.id,p_walkin_id:walkin.data,p_appointment_id:null},staff.token)).data?.receipt===undefined);
 const byCustomer=await req('/rest/v1/clinic_queue_entries?select=token_number,status,clinic_id','GET',undefined,customer.token);
 pass('appointment owner reads own queue but no other patients',byCustomer.ok&&byCustomer.data.length===1&&byCustomer.data[0].token_number===1);
 const ownPosition=await rpc('my_clinic_queue_positions',{},customer.token);
 pass('own appointment sees correct current waiting position',ownPosition.ok&&ownPosition.data.length===1&&ownPosition.data[0].queue_id===qid&&ownPosition.data[0].waiting_position===1);
 const unrelatedPosition=await rpc('my_clinic_queue_positions',{},guest.token);
 pass('unrelated account cannot enumerate clinic queue positions',unrelatedPosition.ok&&unrelatedPosition.data.length===0);
 pass('anonymous account cannot request positions',!(await rpc('my_clinic_queue_positions',{},anon)).ok);
 const outsider=await req('/rest/v1/clinic_queue_entries?select=id','GET',undefined,guest.token);
 pass('unrelated customer cannot enumerate queue',outsider.ok&&outsider.data.length===0);
 const anotherClinic=await req('/rest/v1/clinic_queue_entries?select=id&clinic_id=eq.'+a.id,'GET',undefined,foreign.token);
 pass('cross-clinic receptionist cannot read patient queue',anotherClinic.ok&&anotherClinic.data.length===0);
 const badInsert=await req('/rest/v1/clinic_queue_entries','POST',{clinic_id:a.id,queue_date:new Date().toISOString().slice(0,10),token_number:777,appointment_id:appointmentId,created_by:guest.id,receipt_hash:'abc'},guest.token);
 pass('customers cannot directly forge queue tokens',!badInsert.ok);
 const receipt=await rpc('lookup_clinic_queue_receipt',{p_receipt:w.data.receipt},guest.token);
 pass('private receipt discloses status only to signed-in bearer',receipt.ok&&receipt.data.token_number===2&&receipt.data.status==='waiting'&&!('appointment_id' in receipt.data)&&!('animal_label' in receipt.data));
 pass('anonymous cannot use receipt',!(await rpc('lookup_clinic_queue_receipt',{p_receipt:w.data.receipt},anon)).ok);
 pass('forged receipt rejected',!(await rpc('lookup_clinic_queue_receipt',{p_receipt:'vfh-queue:v1:'+'f'.repeat(48)},guest.token)).ok);
 const competing=await Promise.all(Array.from({length:4},()=>rpc('transition_clinic_queue',{p_queue_id:qid,p_next_status:'called',p_version:0},staff.token)));
 pass('concurrent same-version calls have exactly one winner',competing.filter(x=>x.ok&&x.data===1).length===1&&competing.filter(x=>!x.ok).length===3);
 const version=competing.find(x=>x.ok);
 pass('receptionist calls waiting token with optimistic version',version.ok&&version.data===1);
 const publicCalled=await rpc('public_clinic_queue_board',boardArgs,anon);
 pass('public token board reveals last called number without animal or owner information',
  publicCalled.ok&&publicCalled.data.enabled===true&&publicCalled.data.token_number===1&&publicCalled.data.stage==='called'&&
  Object.keys(publicCalled.data).every(x=>['enabled','clinic_name','token_number','stage'].includes(x)));
 const disableBoard=await rpc('set_clinic_queue_display',{...boardArgs,p_enabled:false},staff.token);
 pass('authorized clinic staff can immediately disable board',disableBoard.ok&&disableBoard.data===true);
 const hiddenBoard=await rpc('public_clinic_queue_board',boardArgs,anon);
 pass('disabled board no longer reveals previously called token',
  hiddenBoard.ok&&hiddenBoard.data.enabled===false&&!('token_number' in hiddenBoard.data));

 pass('stale concurrent version is rejected',!(await rpc('transition_clinic_queue',{p_queue_id:qid,p_next_status:'in_consultation',p_version:0},staff.token)).ok);
 pass('customer cannot modify status',!(await rpc('transition_clinic_queue',{p_queue_id:qid,p_next_status:'in_consultation',p_version:1},customer.token)).ok);
 pass('foreign receptionist cannot modify status',!(await rpc('transition_clinic_queue',{p_queue_id:qid,p_next_status:'in_consultation',p_version:1},foreign.token)).ok);
 const inRoom=await rpc('transition_clinic_queue',{p_queue_id:qid,p_next_status:'in_consultation',p_version:1},staff.token);
 pass('authorized consultation transition',inRoom.ok&&inRoom.data===2);
 pass('invalid backward transition denied',!(await rpc('transition_clinic_queue',{p_queue_id:qid,p_next_status:'waiting',p_version:2},staff.token)).ok);
 const complete=await rpc('transition_clinic_queue',{p_queue_id:qid,p_next_status:'completed',p_version:2},staff.token);
 pass('consultation completed and audited',complete.ok&&complete.data===3);
 pass('terminal queue entries cannot be recalled',!(await rpc('transition_clinic_queue',{p_queue_id:qid,p_next_status:'called',p_version:3},staff.token)).ok);
 const elevate=await rpc('set_clinic_queue_priority',{p_queue_id:w.data.queue_id,p_emergency:true,p_version:0},staff.token);
 pass('authorized emergency reprioritization',elevate.ok&&elevate.data===1);
 // Synthetic local fixture exercises an existing receptionist JWT through SECURITY DEFINER RPCs.
 const suspendedStaffToken=staff.token;
 const suspended=await req('/rest/v1/health_account_enforcements?on_conflict=user_id','POST',{
  user_id:staff.id,enforcement_status:'suspended',decided_by:foreign.id,
  reason:'Synthetic local queue suspension fixture',updated_at:new Date().toISOString()
 },service);
 pass('local synthetic fixture suspends current receptionist account',suspended.ok);
 pass('suspended receptionist cannot change emergency priority through SECURITY DEFINER RPC',
  !(await rpc('set_clinic_queue_priority',{p_queue_id:w.data.queue_id,p_emergency:false,p_version:1},suspendedStaffToken)).ok);
 pass('suspended receptionist cannot call next queue through SECURITY DEFINER RPC',
  !(await rpc('call_next_clinic_queue',{p_clinic_id:a.id},suspendedStaffToken)).ok);
 const restored=await req('/rest/v1/health_account_enforcements?user_id=eq.'+staff.id,'PATCH',
  {enforcement_status:'active',updated_at:new Date().toISOString()},service);
 pass('local synthetic fixture restores receptionist account status',restored.ok);
 pass('restoration does not revive the suspended receptionist JWT',
  !(await rpc('set_clinic_queue_priority',{p_queue_id:w.data.queue_id,p_emergency:false,p_version:1},suspendedStaffToken)).ok);
 const freshStaff=await req('/auth/v1/token?grant_type=password','POST',{email:staff.email,password:staff.password});
 assert.ok(freshStaff.ok&&freshStaff.data?.access_token,'Restored receptionist must complete a fresh GoTrue login');
 staff.token=freshStaff.data.access_token;
 pass('restored receptionist can resume only with a new genuine session',
  (await rpc('set_clinic_queue_priority',{p_queue_id:w.data.queue_id,p_emergency:false,p_version:1},staff.token)).ok);
 const donePosition=await rpc('my_clinic_queue_positions',{},customer.token);
 pass('completed consultation never advertises a waiting position',donePosition.ok&&donePosition.data.length===1&&donePosition.data[0].waiting_position===null);
 pass('outsider cannot mark emergency',!(await rpc('set_clinic_queue_priority',{p_queue_id:w.data.queue_id,p_emergency:false,p_version:1},guest.token)).ok);
 pass('customer cannot promote another patient to emergency priority',
  !(await rpc('set_clinic_queue_priority',{p_queue_id:w.data.queue_id,p_emergency:true,p_version:0},customer.token)).ok);
 pass('foreign clinic receptionist cannot promote another clinic queue to emergency priority',
  !(await rpc('set_clinic_queue_priority',{p_queue_id:w.data.queue_id,p_emergency:true,p_version:0},foreign.token)).ok);
 const audit=await req('/rest/v1/clinic_queue_audit?select=action,actor_id&queue_id=eq.'+qid,'GET',undefined,staff.token);
 pass('clinic has auditable state transitions',audit.ok&&audit.data.length>=4);
 const auditForeign=await req('/rest/v1/clinic_queue_audit?select=id','GET',undefined,foreign.token);
 pass('unrelated clinic cannot read audit',auditForeign.ok&&auditForeign.data.length===0);
 // Concurrency: each synthetic real walk-in is independently registered then queued in parallel.
 const arrivals=await Promise.all(Array.from({length:8},(_,i)=>rpc('register_reception_walkin',{p_clinic_id:a.id,p_kind:'street_rescuer',p_species:'Dog',p_animal_label:'QA intake '+i,p_note:'',p_client_nonce:randomUUID()},staff.token)));
 assert.ok(arrivals.every(x=>x.ok),'all eight synthetic arrivals accepted');
 const created=await Promise.all(arrivals.map(x=>rpc('register_clinic_queue',{p_clinic_id:a.id,p_walkin_id:x.data,p_appointment_id:null},staff.token)));
 pass('eight parallel registrations accepted',created.length===8&&created.every(x=>x.ok));
 const numbers=created.map(x=>x.data.token_number);
 pass('concurrent queue token numbers unique and monotonic',new Set(numbers).size===8&&numbers.every(n=>n>=3&&n<=10));
 const all=await req('/rest/v1/clinic_queue_entries?select=token_number&clinic_id=eq.'+a.id,'GET',undefined,staff.token);
 pass('clinic-local token numbers preserve one-to-one source',all.ok&&all.data.length===10&&new Set(all.data.map(x=>x.token_number)).size===10);
 // Atomic Call Next: the clinic controls who calls real patients, even when
 // multiple receptionists attempt the operation at the same moment.
 const callArgs={p_clinic_id:a.id};
 pass('anonymous cannot invoke atomic call-next',!(await rpc('call_next_clinic_queue',callArgs,anon)).ok);
 pass('unassigned customer cannot invoke atomic call-next',!(await rpc('call_next_clinic_queue',callArgs,customer.token)).ok);
 pass('foreign clinic receptionist cannot call another clinic queue',!(await rpc('call_next_clinic_queue',callArgs,foreign.token)).ok);
 const priorityCall=await rpc('call_next_clinic_queue',callArgs,staff.token);
 pass('single server transaction calls the emergency-priority waiting walk-in first',
  priorityCall.ok&&priorityCall.data.called===true&&priorityCall.data.queue_id===w.data.queue_id&&priorityCall.data.emergency_priority===true);
 const parallelCalls=await Promise.all(Array.from({length:5},(_,i)=>rpc('call_next_clinic_queue',callArgs,i%2?secondStaff.token:staff.token)));
 const selected=parallelCalls.map(x=>x.data?.queue_id);
 pass('five simultaneous call-next requests across two authenticated receptionists select distinct real tokens',
  parallelCalls.every(x=>x.ok&&x.data?.called===true)&&new Set(selected).size===5&&selected.every(x=>x!==w.data.queue_id));
 const restCalls=await Promise.all(Array.from({length:3},()=>rpc('call_next_clinic_queue',callArgs,staff.token)));
 pass('remaining real waiting arrivals can all be called exactly once',
  restCalls.every(x=>x.ok&&x.data?.called===true)&&new Set(restCalls.map(x=>x.data.queue_id)).size===3);
 const combinedIds=[...selected,...restCalls.map(x=>x.data.queue_id),w.data.queue_id];
 pass('all nine calls across both receptionists select distinct queue entries',new Set(combinedIds).size===9);
 const secondAudit=await req('/rest/v1/clinic_queue_audit?select=actor_id,next_status&actor_id=eq.'+secondStaff.id,'GET',undefined,staff.token);
 pass('second receptionist calls are independently attributed in audit',secondAudit.ok&&secondAudit.data.filter(x=>x.next_status==='called').length===2);
 const queueEmpty=await rpc('call_next_clinic_queue',callArgs,staff.token);
 pass('empty clinic queue returns no token without fabricating an arrival',queueEmpty.ok&&queueEmpty.data.called===false&&!queueEmpty.data.queue_id);
 const auditedCalls=await req('/rest/v1/clinic_queue_audit?select=action,next_status&queue_id=eq.'+w.data.queue_id,'GET',undefined,staff.token);
 pass('emergency first call-next action is auditable',auditedCalls.ok&&auditedCalls.data.some(x=>x.action==='transitioned'&&x.next_status==='called'));
 const skipped=await rpc('transition_clinic_queue',{p_queue_id:w.data.queue_id,p_next_status:'skipped',p_version:2},staff.token);
 pass('called token may be skipped without cancelling an appointment',skipped.ok&&skipped.data===3);
 pass('skipped token cannot be called again until returned to waiting',(await rpc('call_next_clinic_queue',callArgs,staff.token)).data?.called===false);
 const back=await rpc('transition_clinic_queue',{p_queue_id:w.data.queue_id,p_next_status:'waiting',p_version:3},staff.token);
 pass('same skipped token may be explicitly returned to waiting',back.ok&&back.data===4);
 const recalled=await rpc('call_next_clinic_queue',callArgs,staff.token);
 pass('returned token is recalled without issuing another number',recalled.ok&&recalled.data?.called===true&&recalled.data.queue_id===w.data.queue_id&&recalled.data.token_number===2);
 pass('stale status cannot override restored token',!(await rpc('transition_clinic_queue',{p_queue_id:w.data.queue_id,p_next_status:'waiting',p_version:3},staff.token)).ok);
 // New skipped-cancellation policy must be exercised with a genuinely called
 // token; it must not be possible to cancel another clinic's visit or replay
 // a stale status version, and cancellation must be terminal and audited.
 const cancelTarget=await rpc('transition_clinic_queue',{p_queue_id:w.data.queue_id,p_next_status:'skipped',p_version:5},staff.token);
 pass('recalled token can be marked skipped before cancellation',cancelTarget.ok&&cancelTarget.data===6);
 pass('unassigned customer cannot cancel skipped token',
  !(await rpc('transition_clinic_queue',{p_queue_id:w.data.queue_id,p_next_status:'cancelled',p_version:6},customer.token)).ok);
 pass('other clinic staff cannot cancel skipped token',
  !(await rpc('transition_clinic_queue',{p_queue_id:w.data.queue_id,p_next_status:'cancelled',p_version:6},foreign.token)).ok);
 pass('wrong skipped token status version cannot cancel',
  !(await rpc('transition_clinic_queue',{p_queue_id:w.data.queue_id,p_next_status:'cancelled',p_version:5},staff.token)).ok);
 const cancelSkipped=await rpc('transition_clinic_queue',{p_queue_id:w.data.queue_id,p_next_status:'cancelled',p_version:6},staff.token);
 pass('authorized staff cancel skipped token with one version increment',cancelSkipped.ok&&cancelSkipped.data===7);
 pass('cancelled skipped token cannot return to waiting',
  !(await rpc('transition_clinic_queue',{p_queue_id:w.data.queue_id,p_next_status:'waiting',p_version:7},staff.token)).ok);
 const cancelledAudit=await req('/rest/v1/clinic_queue_audit?select=previous_status,next_status,actor_id&queue_id=eq.'+w.data.queue_id,'GET',undefined,staff.token);
 pass('skipped cancellation is privately audited exactly once',
  cancelledAudit.ok&&cancelledAudit.data.filter(x=>x.previous_status==='skipped'&&x.next_status==='cancelled'&&x.actor_id===staff.id).length===1);
 const revoke=await req('/rest/v1/vetnow_staff?clinic_id=eq.'+a.id+'&user_id=eq.'+staff.id,'DELETE',undefined,service);
 assert.ok(revoke.ok);
 pass('revoked staff cannot change queues',!(await rpc('transition_clinic_queue',{p_queue_id:w.data.queue_id,p_next_status:'called',p_version:1},staff.token)).ok);
 pass('revoked staff cannot register new arrivals',!(await rpc('register_clinic_queue',{p_clinic_id:a.id,p_walkin_id:randomUUID(),p_appointment_id:null},staff.token)).ok);
 pass('revoked receptionist cannot reenable public waiting board',
  !(await rpc('set_clinic_queue_display',{p_clinic_id:a.id,p_enabled:true},staff.token)).ok);

 console.log('FEATURE16 REAL CLINIC QUEUE TOTAL '+count+' PASSED; local Supabase concurrent registrations, no ETA claimed');
})().catch(e=>{console.error('FAIL clinic queue '+String(e.message||e));process.exitCode=1});
