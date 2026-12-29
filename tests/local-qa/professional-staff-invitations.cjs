/* Feature 10: genuine disposable local GoTrue sessions, PostgREST RLS and invitation RPC tests.
 * Synthetic identities only; cannot verify real veterinary credentials or hosted OAuth.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Refusing nonlocal QA URL');
let count=0;
function pass(name,predicate){assert.ok(predicate,name);count++;console.log('PASS staff invitations '+name)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const text=await r.text();let data=null;try{data=JSON.parse(text)}catch{}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){
 const email='invitation-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const made=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(made.ok,'Synthetic Auth account '+label);
 const signed=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(signed.ok&&signed.data?.access_token,'Genuine local session '+label);
 return{id:made.data.id,token:signed.data.access_token};
}
(async()=>{
 const [admin,invitee,other,outsider]=await Promise.all(['admin','invitee','other','outsider'].map(user));
 const adminRole=await req('/rest/v1/admin_users','POST',{user_id:admin.id},service);
 assert.ok(adminRole.ok,'Test-only platform admin');
 const verified=new Date().toISOString();
 const clinic=await req('/rest/v1/clinics?select=*','POST',{
  name:'QA STAFF INVITATION CLINIC',doctor_details:'Synthetic only',
  address:'QA street',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
  latitude:19.076,longitude:72.878,consultation_fee_paise:0,services:['consultation'],species:['Dog'],
  doctor_name:'QA',registration_number:'QA-NONREAL',registration_authority:'QA',
  identity_checked_at:verified,registration_checked_at:verified,
  qualifications_checked_at:verified,clinic_checked_at:verified,
  verification_status:'approved',active:true,published:true
 },service);
 assert.ok(clinic.ok&&clinic.data?.length===1,'Synthetic local clinic');const clinicId=clinic.data[0].id;
 const args={p_clinic:clinicId,p_user:invitee.id,p_role:'receptionist'};
 pass('outsider cannot issue staff invitation',!(await rpc('issue_professional_invitation',args,outsider.token)).ok);
 pass('anonymous cannot issue invitation',!(await rpc('issue_professional_invitation',args,anon)).ok);
 pass('administrator cannot invite own account',!(await rpc('issue_professional_invitation',{...args,p_user:admin.id},admin.token)).ok);
 pass('administrator cannot issue unsupported role',!(await rpc('issue_professional_invitation',{...args,p_role:'platform_admin'},admin.token)).ok);
 pass('general invitation cannot bypass veterinarian review',!(await rpc('issue_professional_invitation',{...args,p_role:'veterinarian'},admin.token)).ok);
 pass('general invitation cannot bypass clinic-owner review',!(await rpc('issue_professional_invitation',{...args,p_role:'clinic_owner'},admin.token)).ok);
 const issued=await rpc('issue_professional_invitation',args,admin.token);
 pass('administrator issues account-bound invitation',issued.ok&&/^[0-9a-f-]{36}$/i.test(issued.data));
 const invitation=issued.data;
 const privateRead=await req('/rest/v1/professional_staff_invitations?select=id,professional_role,user_id&clinic_id=eq.'+clinicId,'GET',undefined,invitee.token);
 pass('invited user reads only their invitation',privateRead.ok&&privateRead.data.length===1&&privateRead.data[0].id===invitation&&privateRead.data[0].user_id===invitee.id);
 const hidden=await req('/rest/v1/professional_staff_invitations?select=id','GET',undefined,outsider.token);
 pass('uninvited account cannot enumerate invitations',hidden.ok&&hidden.data.length===0);
 pass('wrong recipient cannot accept invitation',!(await rpc('accept_professional_invitation',{p_id:invitation},other.token)).ok);
 const before=await req('/rest/v1/vetnow_staff?select=user_id&clinic_id=eq.'+clinicId,'GET',undefined,service);
 pass('invitation issuance does not create clinic membership',before.ok&&before.data.length===0);
 pass('uninvited account cannot forge direct invitation insert',!(await req('/rest/v1/professional_staff_invitations','POST',{clinic_id:clinicId,user_id:outsider.id,professional_role:'clinic_owner',issued_by:admin.id},outsider.token)).ok);
 pass('invitee cannot mutate invitation status directly',!(await req('/rest/v1/professional_staff_invitations?id=eq.'+invitation,'PATCH',{accepted_at:new Date().toISOString()},invitee.token)).ok);
 const accepted=await rpc('accept_professional_invitation',{p_id:invitation},invitee.token);
 pass('recipient accepts only matching account invitation',accepted.ok&&accepted.data===true);
 const staff=await req('/rest/v1/vetnow_staff?select=professional_role&clinic_id=eq.'+clinicId+'&user_id=eq.'+invitee.id,'GET',undefined,invitee.token);
 pass('acceptance creates clinic-scoped receptionist membership',staff.ok&&staff.data.length===1&&staff.data[0].professional_role==='receptionist');
 const bypass=await req('/rest/v1/vetnow_staff?clinic_id=eq.'+clinicId+'&user_id=eq.'+invitee.id,'PATCH',{professional_role:'veterinarian'},admin.token);
 pass('direct admin promotion cannot bypass veterinarian review',!bypass.ok);
 pass('invitation cannot be accepted twice',!(await rpc('accept_professional_invitation',{p_id:invitation},invitee.token)).ok);
 pass('outsider cannot revoke invitation',!(await rpc('revoke_professional_invitation',{p_id:invitation},outsider.token)).ok);
 const future=await rpc('issue_professional_invitation',{p_clinic:clinicId,p_user:other.id,p_role:'clinic_administrator'},admin.token);
 pass('administrator can invite a different confirmed account',future.ok&&/^[0-9a-f-]{36}$/i.test(future.data));
 pass('recipient cannot revoke invitation as administrator',!(await rpc('revoke_professional_invitation',{p_id:future.data},other.token)).ok);
 const revoked=await rpc('revoke_professional_invitation',{p_id:future.data},admin.token);
 pass('administrator revokes outstanding invitation',revoked.ok&&revoked.data===true);
 pass('revoked invitation cannot be accepted',!(await rpc('accept_professional_invitation',{p_id:future.data},other.token)).ok);
 const expiring=await rpc('issue_professional_invitation',{p_clinic:clinicId,p_user:other.id,p_role:'receptionist'},admin.token);
 assert.ok(expiring.ok,'Synthetic expiry fixture');
 const expired=await req('/rest/v1/professional_staff_invitations?id=eq.'+expiring.data,'PATCH',{expires_at:new Date(Date.now()-60000).toISOString()},service);
 assert.ok(expired.ok,'Synthetic service-role expiry only in disposable local database');
 pass('expired invitation cannot be accepted',!(await rpc('accept_professional_invitation',{p_id:expiring.data},other.token)).ok);
 const pending=await rpc('issue_professional_invitation',args,admin.token);
 assert.ok(pending.ok,'Pending invite for membership revocation test');
 const removed=await req('/rest/v1/vetnow_staff?clinic_id=eq.'+clinicId+'&user_id=eq.'+invitee.id,'DELETE',undefined,service);
 pass('admin revokes existing clinic membership',removed.ok);
 const after=await req('/rest/v1/professional_staff_invitations?select=revoked_at&id=eq.'+pending.data,'GET',undefined,admin.token);
 pass('membership removal invalidates outstanding invitation',after.ok&&after.data.length===1&&after.data[0].revoked_at!==null);
 pass('previously removed recipient cannot regain role through pending invitation',!(await rpc('accept_professional_invitation',{p_id:pending.data},invitee.token)).ok);
 const absent=await req('/rest/v1/vetnow_staff?select=user_id&clinic_id=eq.'+clinicId,'GET',undefined,service);
 pass('revocation leaves clinic membership removed',absent.ok&&absent.data.length===0);
 const activeStaff=await rpc('issue_professional_invitation',{p_clinic:clinicId,p_user:other.id,p_role:'clinic_administrator'},admin.token);
 assert.ok(activeStaff.ok,'Verified-clinic staff fixture');
 pass('staff invitation is accepted before clinic suspension',(await rpc('accept_professional_invitation',{p_id:activeStaff.data},other.token)).ok);
 const pendingSuspension=await rpc('issue_professional_invitation',{p_clinic:clinicId,p_user:outsider.id,p_role:'receptionist'},admin.token);
 assert.ok(pendingSuspension.ok,'Pending invitation fixture');
 const sampleSlot=await req('/rest/v1/vetnow_slots?select=id','POST',{
  clinic_id:clinicId,starts_at:new Date(Date.now()+86400000).toISOString(),
  ends_at:new Date(Date.now()+88200000).toISOString(),capacity:1,is_open:true
 },service);
 assert.ok(sampleSlot.ok&&sampleSlot.data?.length===1,'Synthetic clinic schedule for suspension read test');
 const suspend=await req('/rest/v1/clinics?id=eq.'+clinicId,'PATCH',{published:false,verification_status:'suspended'},service);
 pass('verification withdrawal can suspend clinic',suspend.ok);
 const membersAfter=await req('/rest/v1/vetnow_staff?select=user_id&clinic_id=eq.'+clinicId,'GET',undefined,service);
 pass('clinic suspension revokes all accepted memberships',membersAfter.ok&&membersAfter.data.length===0);
 const pendingAfter=await req('/rest/v1/professional_staff_invitations?select=revoked_at&id=eq.'+pendingSuspension.data,'GET',undefined,service);
 pass('clinic suspension revokes pending invitations',pendingAfter.ok&&pendingAfter.data.length===1&&pendingAfter.data[0].revoked_at!==null);
 pass('no invitations are issued for suspended clinics',!(await rpc('issue_professional_invitation',{p_clinic:clinicId,p_user:outsider.id,p_role:'receptionist'},admin.token)).ok);
 pass('revoked invitation cannot be accepted after suspension',!(await rpc('accept_professional_invitation',{p_id:pendingSuspension.data},outsider.token)).ok);
 const syntheticStale=await req('/rest/v1/vetnow_staff?select=user_id','POST',{
  clinic_id:clinicId,user_id:other.id,professional_role:'clinic_administrator'
 },service);
 assert.ok(syntheticStale.ok,'Service-only orphaned membership fixture in disposable local QA');
 const protectedSlots=await req('/rest/v1/vetnow_slots?select=id&clinic_id=eq.'+clinicId,'GET',undefined,other.token);
 pass('stale staff assignment cannot read a suspended clinic schedule',
  protectedSlots.ok&&protectedSlots.data.length===0);
 const forbiddenMutation=await req('/rest/v1/vetnow_slots?select=id','POST',{
  clinic_id:clinicId,starts_at:new Date(Date.now()+90000000).toISOString(),
  ends_at:new Date(Date.now()+91800000).toISOString(),capacity:1,is_open:true
 },other.token);
 pass('stale staff assignment cannot create suspended clinic slots',!forbiddenMutation.ok);
 const cleanStale=await req('/rest/v1/vetnow_staff?clinic_id=eq.'+clinicId+'&user_id=eq.'+other.id,'DELETE',undefined,service);
 assert.ok(cleanStale.ok,'Remove synthetic orphan before reverification checks');

 const restore=await req('/rest/v1/clinics?id=eq.'+clinicId,'PATCH',{published:true,verification_status:'approved'},service);
 assert.ok(restore.ok,'Independent re-verification fixture');
 const membersRestored=await req('/rest/v1/vetnow_staff?select=user_id&clinic_id=eq.'+clinicId,'GET',undefined,service);
 pass('reverification does not silently restore former staff',membersRestored.ok&&membersRestored.data.length===0);
 pass('reverification does not reactivate revoked invitations',!(await rpc('accept_professional_invitation',{p_id:pendingSuspension.data},outsider.token)).ok);
 console.log('FEATURE10 PROFESSIONAL INVITATION AUTH TOTAL '+count+' PASSED; synthetic local accounts only');
})().catch(err=>{console.error('FAIL staff invitation QA '+String(err.message||err).replace(/[0-9a-f]{48,}/ig,'[REDACTED]'));process.exitCode=1});
