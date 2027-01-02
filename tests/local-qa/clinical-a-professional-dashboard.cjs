/* Feature 10 clinic dashboard: real synthetic Auth and negative authorization. */
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Local disposable keys required');
let n=0;function pass(label,yes){assert.ok(yes,label);console.log('PASS clinic dashboard '+label);n++}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
 Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
 ...(body===undefined?{}:{body:JSON.stringify(body)})});let data;const raw=await r.text();
 try{data=JSON.parse(raw)}catch{data=raw}return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>api('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){
 const email='qa-dashboard-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const b=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(b.ok&&b.data.access_token);
 return{id:a.data.id,token:b.data.access_token,email,password};
}
(async()=>{
 const [owner,vet,reception,foreign,outsider]=await Promise.all(['customer','doctor','reception','foreign','outsider'].map(user));
 const now=new Date().toISOString();
 const c=name=>({name,doctor_details:'Synthetic testing only',address:'QA Street',city:'Mumbai',state:'Maharashtra',
 pin_code:'400001',phone:'0000000000',latitude:19.08,longitude:72.88,consultation_fee_paise:0,services:['consultation'],species:['Dog'],
 doctor_name:'Synthetic registered doctor',registration_number:'QA-ONLY',registration_authority:'QA',identity_checked_at:now,
 registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true});
 const clinics=await api('/rest/v1/clinics?select=id','POST',[c('Dashboard QA A'),c('Dashboard QA B')],service);
 assert.ok(clinics.ok&&clinics.data.length===2);const [a,b]=clinics.data;
 const staff=await api('/rest/v1/vetnow_staff','POST',[
 {clinic_id:a.id,user_id:vet.id,professional_role:'veterinarian'},
 {clinic_id:a.id,user_id:reception.id,professional_role:'receptionist'},
 {clinic_id:b.id,user_id:foreign.id,professional_role:'veterinarian'}],service);assert.ok(staff.ok);
 const t1=new Date(Date.now()+2*3600000).toISOString(),t2=new Date(Date.now()+2.5*3600000).toISOString();
 const s=await api('/rest/v1/vetnow_slots?select=id,starts_at','POST',{clinic_id:a.id,starts_at:t1,ends_at:t2,capacity:4,is_open:true},service);
 assert.ok(s.ok&&s.data.length===1);
 pass('unsigned caller cannot access clinic statistics',!(await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},anon)).ok);
 pass('customer cannot access private clinic statistics',!(await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},owner.token)).ok);
 pass('unassigned account denied',!(await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},outsider.token)).ok);
 pass('veterinarian at other clinic denied',!(await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},foreign.token)).ok);
 const empty=await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},vet.token);
 pass('current assigned veterinarian receives numeric real counts',empty.ok&&empty.data.pending===0&&empty.data.slots===1&&empty.data.active_veterinarians===1);
 const booking=await api('/rest/v1/appointment_requests?select=id','POST',
  {user_id:owner.id,clinic_id:a.id,animal_name:'Synthetic dashboard pet',reason:'Synthetic test',slot_id:s.data[0].id,requested_at:t1},owner.token);
 assert.ok(booking.ok&&booking.data.length===1);
 const requested=await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},reception.token);
 pass('receptionist sees only assigned clinic appointment counters',requested.ok&&requested.data.pending===1&&requested.data.upcoming===1);
 const confirmed=await rpc('clinic_appointment_action',{p_id:booking.data[0].id,p_status:'confirmed',p_note:''},reception.token);
 assert.ok(confirmed.ok&&confirmed.data===true);
 const updated=await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},vet.token);
 pass('server counts change after genuine clinic confirmation',updated.ok&&updated.data.pending===0&&updated.data.confirmed===1&&updated.data.upcoming===1);
 const otherCount=await rpc('professional_clinic_dashboard_summary',{p_clinic:b.id},foreign.token);
 pass('other clinic aggregate cannot include a foreign patient',otherCount.ok&&otherCount.data.confirmed===0);
 // Changing clinic verification is a privileged workflow and must use an
 // authenticated platform administrator. A service-key PATCH is intentionally
 // rejected by the verified-clinic mutation audit/authorization trigger.
 const admin=await user('admin');const adminRole=await api('/rest/v1/admin_users','POST',{user_id:admin.id},service);
 assert.ok(adminRole.ok,'Synthetic platform administrator provisioned for clinic suspension');
 await upgradeToAal2(admin,anon);
 const suspend=await rpc('decide_health_account_enforcement',{p_target_user:vet.id,p_new_status:'suspended',p_reason:'Synthetic dashboard suspension regression'},admin.token);
 assert.ok(suspend.ok&&suspend.data===true);
 const suspended=await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},reception.token);
 pass('individually suspended veterinarian excluded from active count',suspended.ok&&suspended.data.active_veterinarians===0);
 pass('suspended veterinarian old session denied dashboard',!(await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},vet.token)).ok);
 const blockedReadd=await api('/rest/v1/vetnow_staff?select=user_id','POST',
   {clinic_id:a.id,user_id:vet.id,professional_role:'veterinarian'},service);
 pass('suspended doctor cannot be reattached even by a privileged staff import',
   !blockedReadd.ok);
 const blockedForeign=await api('/rest/v1/vetnow_staff?select=user_id','POST',
   {clinic_id:b.id,user_id:vet.id,professional_role:'veterinarian'},service);
 pass('suspended doctor cannot be assigned to a different clinic',
   !blockedForeign.ok);

 const restore=await rpc('decide_health_account_enforcement',{p_target_user:vet.id,p_new_status:'active',p_reason:'Synthetic dashboard restoration regression'},admin.token);
 assert.ok(restore.ok&&restore.data===true);
 const restored=await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},reception.token);
 pass('restored account does not implicitly restore active clinic membership',restored.ok&&restored.data.active_veterinarians===0);
 const revokedVetToken=vet.token;
 pass('restored account does not revive the previously suspended veterinarian JWT',!(await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},revokedVetToken)).ok);
 const restoredLogin=await api('/auth/v1/token?grant_type=password','POST',{email:vet.email,password:vet.password});
 assert.ok(restoredLogin.ok&&restoredLogin.data?.access_token,'Restored veterinarian must authenticate again');
 vet.token=restoredLogin.data.access_token;
 pass('freshly authenticated but unassigned veterinarian remains denied dashboard',!(await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},vet.token)).ok);
 const reassigned=await api('/rest/v1/vetnow_staff','POST',{clinic_id:a.id,user_id:vet.id,professional_role:'veterinarian'},service);
 assert.ok(reassigned.ok);
 const assignedAgain=await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},vet.token);
 pass('explicit fixture reassignment restores eligible doctor count',assignedAgain.ok&&assignedAgain.data.active_veterinarians===1);
 // Disposable service-role fixture only: simulate an imported historical
 // enforcement state without the normal RPC's membership-deletion side effect.
 // The aggregate must still exclude a stale membership independently.
 const historical=await api('/rest/v1/health_account_enforcements?user_id=eq.'+vet.id+'&select=user_id,enforcement_status',
   'PATCH',{enforcement_status:'suspended'},service);
 assert.ok(historical.ok&&historical.data.length===1&&historical.data[0].enforcement_status==='suspended',
   'isolated stale-membership fixture');
 const staleMember=await api('/rest/v1/vetnow_staff?select=user_id&clinic_id=eq.'+a.id+'&user_id=eq.'+vet.id,
   'GET',undefined,service);
 pass('stale private membership is present only in deliberately inconsistent test fixture',
   staleMember.ok&&staleMember.data.length===1);
 const staleSummary=await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},reception.token);
 pass('server aggregate excludes suspended doctor even with stale membership',
   staleSummary.ok&&staleSummary.data.active_veterinarians===0);
 pass('suspended doctor cannot use old authenticated dashboard session with stale membership',
   !(await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},vet.token)).ok);
 const resetFixture=await api('/rest/v1/health_account_enforcements?user_id=eq.'+vet.id+'&select=enforcement_status',
   'PATCH',{enforcement_status:'active'},service);
 assert.ok(resetFixture.ok&&resetFixture.data.length===1,
   'isolated fixture restored without recording an operational decision');
 const restoredCount=await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},reception.token);
 pass('eligible veterinarian counted again after simulated restriction cleared',
   restoredCount.ok&&restoredCount.data.active_veterinarians===1);

 const prohibited=await api('/rest/v1/clinics?id=eq.'+a.id,'PATCH',{active:false},owner.token);
 pass('ordinary customer cannot suspend a verified clinic',!prohibited.ok||prohibited.data?.length===0);
 const revoke=await api('/rest/v1/clinics?id=eq.'+a.id+'&select=id,active,published','PATCH',{active:false,published:false},admin.token);
 assert.ok(revoke.ok&&Array.isArray(revoke.data)&&revoke.data.length===1&&revoke.data[0].active===false&&revoke.data[0].published===false,
   'Authorized admin must suspend synthetic clinic via real review controls: '+JSON.stringify(revoke.data));
 pass('verification withdrawal blocks old veterinarian session',!(await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},vet.token)).ok);
 pass('verification withdrawal blocks old receptionist session',!(await rpc('professional_clinic_dashboard_summary',{p_clinic:a.id},reception.token)).ok);
 console.log('FEATURE10 DASHBOARD TOTAL '+n+' PASSED');
})().catch(e=>{console.error('FAIL clinic dashboard '+String(e.stack||e));process.exitCode=1});
