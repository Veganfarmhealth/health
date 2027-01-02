/* B-05: genuine disposable Supabase Auth/PostgreSQL account discovery security. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted project not allowed');
let count=0;const pass=(name,result)=>{assert.ok(result,name);count++;console.log('PASS B05 account discovery '+name)};
async function request(path,method='GET',data,token=anon){
 const res=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});
 let value=null;try{value=await res.json()}catch{}return{ok:res.ok,status:res.status,data:value};
}
const rpc=(name,params,token)=>request('/rest/v1/rpc/'+name,'POST',params,token);
async function user(prefix){const email='qa-discovery-'+prefix+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const r=await request('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(r.ok&&r.data?.id);
 const session=await request('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(session.ok&&session.data?.access_token);
 return{id:r.data.id,email,password,token:session.data.access_token};}
const find=(actor,p_query='',p_role='',p_status='',p_offset=0)=>rpc('admin_search_registered_accounts',{p_query,p_role,p_status,p_offset},actor);
(async()=>{
 const [admin,senior,owner,other]=await Promise.all(['admin','senior','owner','other'].map(user));
 const ar=await request('/rest/v1/admin_users','POST',[{user_id:admin.id},{user_id:senior.id}],service);assert.ok(ar.ok,'synthetic admins');
 await Promise.all([upgradeToAal2(admin,anon),upgradeToAal2(senior,anon)]);
 const adminAal1=await request('/auth/v1/token?grant_type=password','POST',{email:admin.email,password:admin.password});
 assert.ok(adminAal1.ok&&adminAal1.data?.access_token,'Genuine AAL1 login retained for negative regression');
 pass('admin AAL1 cannot perform registered account discovery',!(await find(adminAal1.data.access_token)).ok);
 const provision=execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres',
 '-c',"insert into health_private.senior_account_enforcers(user_id) values ('"+senior.id+"')"],{env:{...process.env,PGPASSWORD:'postgres'},encoding:'utf8'});assert.ok(provision!==undefined);
 const profile=await request('/rest/v1/customer_profiles?select=user_id','POST',{user_id:owner.id,full_name:'Synthetic private owner',phone:'9898989898'},owner.token);
 assert.ok(profile.ok,'owner profile fixture');
 pass('anonymous cannot enumerate Auth accounts',!(await find(anon)).ok);
 pass('ordinary registered account cannot list accounts',!(await find(other.token)).ok);
 const own=await find(admin.token,owner.id);
 pass('administrator can locate an exact registered UUID',own.ok&&own.data?.total===1&&own.data.accounts[0].user_id===owner.id);
 pass('server-classified animal owner role',own.data.accounts[0].primary_role==='animal_owner');
 pass('raw phone and email are absent from administrator payload',!JSON.stringify(own.data).includes(owner.email)&&!JSON.stringify(own.data).includes('9898989898'));
 pass('confirmed email boolean returned without exposing address',own.data.accounts[0].email_confirmed===true);
 pass('ordinary admin cannot search by email',!(await find(admin.token,owner.email)).ok);
 const seniorExact=await find(senior.token,owner.email.toUpperCase());
 pass('senior-only exact verified email lookup finds account without returning email',seniorExact.ok&&seniorExact.data.total===1&&seniorExact.data.accounts[0].user_id===owner.id&&!JSON.stringify(seniorExact.data).includes(owner.email));
 pass('invalid unbounded offset denied',!(await find(admin.token,'','','',10001)).ok);
 pass('unknown role filter denied',!(await find(admin.token,'','root')).ok);
 pass('unknown status filter denied',!(await find(admin.token,'','','erased')).ok);
 const byOwner=await find(admin.token,'','animal_owner');
 pass('role-filtered query includes verified synthetic owner',byOwner.ok&&byOwner.data.accounts.some(x=>x.user_id===owner.id));
 const noUser=await find(admin.token,randomUUID());
 pass('nonexistent UUID returns no invented account',noUser.ok&&noUser.data.total===0&&noUser.data.accounts.length===0);
 const suspended=await rpc('decide_health_account_enforcement',{p_target_user:owner.id,p_new_status:'suspended',p_reason:'Synthetic isolated account suspension for discovery regression'},admin.token);
 assert.ok(suspended.ok,'suspend fixture');
 const lookup=await find(admin.token,owner.id,'','suspended');
 pass('administrator sees genuine suspension state',lookup.ok&&lookup.data.total===1&&lookup.data.accounts[0].enforcement_status==='suspended');
 pass('suspended existing JWT cannot discover accounts',!(await find(owner.token)).ok);
 const active=await find(admin.token,owner.id,'','active');
 pass('server restriction filtering excludes suspended user from active results',active.ok&&active.data.total===0);
 const stillSenior=await find(senior.token,owner.id);
 pass('separately authorized senior retains read privilege',stillSenior.ok&&stillSenior.data.total===1);
 const direct=await request('/rest/v1/health_account_enforcements?select=reason','GET',undefined,other.token);
 pass('ordinary account cannot read private enforcement reason',direct.ok&&direct.data.length===0);
 const control=await find(admin.token,'','','',20);
 pass('pagination is server bounded to 20 results',control.ok&&control.data.accounts.length<=20&&control.data.page_size===20);
 console.log('B05 ACCOUNT DISCOVERY '+count+' PASS; local Auth/JWT/RLS; no hosted access');
})().catch(err=>{console.error('FAIL B05 account discovery '+String(err.stack||err).replace(/[A-Za-z0-9_-]{60,}/g,'[REDACTED]'));process.exitCode=1});
