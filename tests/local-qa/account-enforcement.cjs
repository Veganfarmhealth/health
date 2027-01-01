/* Account enforcement acceptance with genuine disposable local Auth/RLS sessions.
 * B-40 asserts GoTrue session and refresh-token revocation; bearer URLs remain separate.
 */
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted testing is forbidden');
let count=0;function pass(name,ok){assert.ok(ok,name);count++;console.log('PASS account enforcement '+name)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>api('/rest/v1/rpc/'+name,'POST',args,token);
async function makeUser(label){
 const email='enforce-'+label+'-'+randomUUID()+'@example.com',password=randomUUID()+randomUUID();
 const created=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(created.ok&&created.data?.id,'QA GoTrue registration '+label);
 const signed=await api('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(signed.ok&&signed.data?.access_token,'Genuine local session '+label);
 return{id:created.data.id,token:signed.data.access_token,email,password};
}
const readAnimals=who=>api('/rest/v1/customer_animals?select=id,name', 'GET',undefined,who.token);
const action=(actor,target,status,reason)=>rpc('decide_health_account_enforcement',{p_target_user:target.id,p_new_status:status,p_reason:reason},actor.token);
(async()=>{
 const [admin,senior,target,other]=await Promise.all(['admin','senior','target','other'].map(makeUser));
 assert.ok((await api('/rest/v1/admin_users','POST',[{user_id:admin.id},{user_id:senior.id}],service)).ok,'Disposable admin roles');
 // Senior capability is private and deliberately unprovisioned in hosted/production.
 assert.match(senior.id,/^[0-9a-f-]{36}$/i);
 execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres',
  '-c',"insert into health_private.senior_account_enforcers(user_id) values ('"+senior.id+"')"],{env:{...process.env,PGPASSWORD:'postgres'},stdio:'pipe'});
 const initialAdminAal1=admin.token,initialSeniorAal1=senior.token;
 const aal1Decision=await action(admin,target,'suspended','Password only administrator must not restrict an account');
 pass('AAL1 platform administrator cannot modify account enforcement',!aal1Decision.ok&&aal1Decision.data?.code==='42501');
 const aal1SeniorDecision=await action(senior,target,'permanently_banned','Senior administrator cannot act with only a password');
 pass('senior account reviewer must also satisfy AAL2',!aal1SeniorDecision.ok&&aal1SeniorDecision.data?.code==='42501');
 const aal1AdminRead=await api('/rest/v1/health_account_enforcement_audit?select=id','GET',undefined,initialAdminAal1);
 pass('AAL1 platform administrator cannot browse enforcement audit',aal1AdminRead.ok&&aal1AdminRead.data?.length===0);
 await upgradeToAal2(admin,anon);
 await upgradeToAal2(senior,anon);
 pass('independent administrator and senior sessions are server verified AAL2',[admin,senior].every(x=>JSON.parse(Buffer.from(x.token.split('.')[1],'base64url').toString()).aal==='aal2'));
 const own=await api('/rest/v1/customer_animals?select=id','POST',{name:'Synthetic enforcement test animal',species:'Dog',user_id:target.id},target.token);
 const theirs=await api('/rest/v1/customer_animals?select=id','POST',{name:'Unrelated synthetic animal',species:'Cat',user_id:other.id},other.token);
 assert.ok(own.ok&&theirs.ok,'Owner-separated local animals');
 const now=new Date().toISOString();
 const clinic=await api('/rest/v1/clinics?select=*','POST',{
  name:'Synthetic account enforcement clinic',doctor_details:'QA only',address:'Synthetic clinic address',
  city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
  latitude:19.0759,longitude:72.8777,consultation_fee_paise:0,
  services:['consultation'],species:['Dog'],doctor_name:'Synthetic QA veterinarian',
  registration_number:'QA-ENFORCEMENT-SYNTHETIC',registration_authority:'QA synthetic council',
  qualifications:'Local synthetic qualifications',identity_checked_at:now,
  registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,
  verification_status:'approved',active:true,published:true
 },service);
 assert.ok(clinic.ok&&clinic.data?.length===1,'Synthetic verified clinic fixture');
 const clinicId=clinic.data[0].id;
 const staff=await api('/rest/v1/vetnow_staff?select=clinic_id,user_id','POST',
 {clinic_id:clinicId,user_id:target.id,professional_role:'receptionist'},service);
 assert.ok(staff.ok&&staff.data?.length===1,'Synthetic staff membership for ban revocation');
 const pendingInvite=await rpc('issue_professional_invitation',{p_clinic:clinicId,p_user:target.id,p_role:'receptionist'},admin.token);
 assert.ok(pendingInvite.ok,'Synthetic pending invitation for ban revocation');

 pass('existing target JWT can read its own record before enforcement',(await readAnimals(target)).data?.length===1);
 pass('cross-user record remains inaccessible before enforcement',(await readAnimals(other)).data?.length===1);
 pass('outsider cannot impose restrictions',!(await action(other,target,'suspended','Unlawful outside account decision')).ok);
 pass('administrator cannot suspend own account',!(await action(admin,admin,'suspended','Attempted self-action must fail')).ok);
 pass('ordinary administrator cannot permanently ban',!(await action(admin,target,'permanently_banned','Senior review is required for a permanent decision')).ok);
 const suspend=await action(admin,target,'suspended','Account temporarily suspended pending private investigation');
 pass('authorized administrator suspends account with private reason',suspend.ok&&suspend.data===true);
 const status=await rpc('my_health_account_status',{},target.token);
 pass('restricted account can securely learn its own suspension status',status.ok&&status.data==='suspended');
 const blockedRead=await readAnimals(target);
 pass('previously issued JWT cannot read private animal records',blockedRead.ok&&blockedRead.data?.length===0);
 const blockedWrite=await api('/rest/v1/customer_animals?select=id','POST',
 {name:'Forbidden animal insertion',species:'Dog',user_id:target.id},target.token);
 pass('existing JWT cannot insert private animal data',!blockedWrite.ok);
 const revokedStaff=await api('/rest/v1/vetnow_staff?select=user_id&user_id=eq.'+target.id,'GET',undefined,service);
 pass('suspension removes existing clinic membership',revokedStaff.ok&&revokedStaff.data.length===0);
 const revokedInvite=await api('/rest/v1/professional_staff_invitations?select=revoked_at&id=eq.'+pendingInvite.data,'GET',undefined,service);
 pass('suspension revokes pending clinic invitation',revokedInvite.ok&&revokedInvite.data?.length===1&&revokedInvite.data[0].revoked_at!==null);

 const blockedUpdate=await api('/rest/v1/customer_animals?id=eq.'+own.data[0].id,'PATCH',{name:'Forbidden update'},target.token);
 pass('existing JWT cannot update its existing private animal',!blockedUpdate.ok||blockedUpdate.data?.length===0);
 pass('unaffected user remains able to read own medical profile',(await readAnimals(other)).data?.length===1);
 const auditOther=await api('/rest/v1/health_account_enforcement_audit?select=id','GET',undefined,other.token);
 pass('unrelated account cannot enumerate private audit',auditOther.ok&&auditOther.data.length===0);
 const direct=await api('/rest/v1/health_account_enforcements?user_id=eq.'+target.id,'PATCH',{enforcement_status:'active'},other.token);
 pass('direct status update bypass is forbidden',!direct.ok);
 const auditAdmin=await api('/rest/v1/health_account_enforcement_audit?select=actor_id,next_status,reason&user_id=eq.'+target.id,'GET',undefined,admin.token);
 pass('administrator audit records actor status and reason',auditAdmin.ok&&auditAdmin.data?.length===1&&auditAdmin.data[0].actor_id===admin.id&&auditAdmin.data[0].next_status==='suspended');
 const deniedAuditAfterWrite=await api('/rest/v1/health_account_enforcement_audit?select=id&user_id=eq.'+target.id,'GET',undefined,initialAdminAal1);
 pass('AAL1 admin cannot read existing enforcement audit',deniedAuditAfterWrite.ok&&deniedAuditAfterWrite.data.length===0);
 const deniedStateAfterWrite=await api('/rest/v1/health_account_enforcements?select=user_id&user_id=eq.'+target.id,'GET',undefined,initialAdminAal1);
 pass('AAL1 admin cannot read existing enforcement state',deniedStateAfterWrite.ok&&deniedStateAfterWrite.data.length===0);
 pass('ordinary admin cannot impose permanent restriction after suspension',!(await action(admin,target,'permanently_banned','Senior-only permanent ban attempt is rejected')).ok);
 const permanent=await action(senior,target,'permanently_banned','Independent senior review confirms a permanently banned account');
 pass('separately authorized senior administrator imposes permanent ban',permanent.ok&&permanent.data===true);
 pass('permanently banned token remains unable to read own records',(await readAnimals(target)).data?.length===0);
 // A zero-row RLS DELETE can return 2xx, so assert the actual persisted
 // record remains unchanged via service-role inspection rather than trusting
 // the HTTP status or a possibly empty PostgREST representation.
 const blockedDelete=await api('/rest/v1/customer_animals?id=eq.'+own.data[0].id+'&select=id','DELETE',undefined,target.token);
 pass('banned JWT delete is rejected or affects zero visible rows',
  !blockedDelete.ok||Array.isArray(blockedDelete.data)&&blockedDelete.data.length===0);
 const preserved=await api('/rest/v1/customer_animals?id=eq.'+own.data[0].id+'&select=id,name,user_id','GET',undefined,service);
 pass('permanent ban preserves original animal record and ownership',
  preserved.ok&&preserved.data?.length===1&&
  preserved.data[0].id===own.data[0].id&&
  preserved.data[0].user_id===target.id&&
  preserved.data[0].name==='Synthetic enforcement test animal');
 const freshReadAfterDelete=await readAnimals(target);
 pass('banned JWT remains denied read access after attempted delete',
  freshReadAfterDelete.ok&&freshReadAfterDelete.data?.length===0);
 const prohibitedAdmin=await rpc('check_health_admin',{},target.token);
 pass('banned user cannot obtain platform administrator authorization',prohibitedAdmin.ok&&prohibitedAdmin.data===false);
 const immutableAudit=await api('/rest/v1/health_account_enforcement_audit?user_id=eq.'+target.id,'DELETE',undefined,admin.token);
 pass('ordinary admin cannot erase enforcement audit via table API',!immutableAudit.ok);
 pass('non-senior admin cannot reverse permanent ban',!(await action(admin,target,'active','Unapproved restoration attempt is forbidden')).ok);
 const restore=await action(senior,target,'active','Senior review authorizes restoration of the account only');
 pass('senior administrator may restore an account after independent review',restore.ok&&restore.data===true);
 const staleAfterRestore=await readAnimals(target);
 pass('restoration does not revive the pre-suspension JWT',staleAfterRestore.ok&&staleAfterRestore.data?.length===0);
 const freshTargetLogin=await api('/auth/v1/token?grant_type=password','POST',{email:target.email,password:target.password});
 assert.ok(freshTargetLogin.ok&&freshTargetLogin.data?.access_token,'Fresh customer authentication after reinstatement');
 const freshTarget={...target,token:freshTargetLogin.data.access_token};
 pass('fresh login after reinstatement regains the account own records',(await readAnimals(freshTarget)).data?.length===1);
 pass('restoration does not re-grant medical staff privileges',
  (await api('/rest/v1/vetnow_staff?select=user_id&user_id=eq.'+target.id,'GET',undefined,service)).data?.length===0);
 const adminSuspension=await action(senior,admin,'suspended','Senior reviewer temporarily restricts another platform administrator');
 pass('senior administrator can restrict an admin account',adminSuspension.ok&&adminSuspension.data===true);
 const revokedAdmin=await rpc('check_health_admin',{},admin.token);
 pass('preexisting administrator JWT loses platform-admin privilege',revokedAdmin.ok&&revokedAdmin.data===false);
 pass('suspended administrator cannot perform privileged decisions',
  !(await action(admin,other,'suspended','A restricted administrator cannot restrict others')).ok);
 const restoreAdmin=await action(senior,admin,'active','Senior reviewer restores administrator after internal review');
 pass('senior reviewer can restore a previously suspended administrator',restoreAdmin.ok&&restoreAdmin.data===true);

 const audit=await api('/rest/v1/health_account_enforcement_audit?select=previous_status,next_status&user_id=eq.'+target.id,'GET',undefined,senior.token);
 pass('all three enforcement decisions remain auditable',audit.ok&&audit.data.length===3);
 const selfRead=await rpc('my_health_account_status',{},freshTarget.token);
 pass('restored user status remains authenticated and active',selfRead.ok&&selfRead.data==='active');
 const anonAccess=await rpc('my_health_account_status',{},anon);
 pass('anonymous callers cannot use private account-status RPC',!anonAccess.ok);
 console.log('ACCOUNT ENFORCEMENT LOCAL AUTH/RLS TOTAL '+count+' PASSED; Auth JWT revocation and signed Storage links not certified');
})().catch(error=>{console.error('FAIL account enforcement '+String(error.stack||error).replace(/[A-Za-z0-9_-]{50,}/g,'[REDACTED]'));process.exitCode=1});
