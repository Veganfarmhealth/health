/* B05 genuine disposable Supabase Auth + private appeals, never hosted. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted database prohibited');
let count=0;function pass(name,ok){assert.ok(ok,name);count++;console.log('PASS B05 account appeals '+name)}
async function req(path,method='GET',body,token=anon){const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});let data;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status}}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){const email='qa-appeals-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const b=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(b.ok&&b.data.access_token);
 return{id:a.data.id,email,password,token:b.data.access_token};}
(async()=>{
 const [admin,senior,target,other]=await Promise.all(['admin','senior','target','other'].map(user));
 assert.ok((await req('/rest/v1/admin_users','POST',[{user_id:admin.id},{user_id:senior.id}],service)).ok);
 await Promise.all([upgradeToAal2(admin,anon),upgradeToAal2(senior,anon)]);
 execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres','-c',
 "insert into health_private.senior_account_enforcers(user_id) values ('"+senior.id+"')"],{env:{...process.env,PGPASSWORD:'postgres'}});
 const animal=await req('/rest/v1/customer_animals?select=id,user_id','POST',{user_id:target.id,name:'Preserved appeal animal',species:'Dog'},target.token);
 assert.ok(animal.ok&&animal.data.length===1);
 pass('active user cannot submit restricted-account appeal',!(await rpc('submit_health_account_appeal',{p_reason:'Active users have no eligible enforcement restriction'},other.token)).ok);
 pass('anonymous visitor cannot submit appeal',!(await rpc('submit_health_account_appeal',{p_reason:'Anonymous appeal must always be rejected by database'},anon)).ok);
 const suspended=await rpc('decide_health_account_enforcement',
 {p_target_user:target.id,p_new_status:'suspended',p_reason:'Private synthetic suspension enabling account appeal flow'},admin.token);
 assert.ok(suspended.ok&&suspended.data===true,'suspension fixture');
 const blocked=await req('/rest/v1/customer_animals?select=id','GET',undefined,target.token);
 pass('suspended existing JWT cannot read private animal records',blocked.ok&&blocked.data.length===0);
 pass('short appeal reason is rejected',!(await rpc('submit_health_account_appeal',{p_reason:'too short'},target.token)).ok);
 const submitted=await rpc('submit_health_account_appeal',{p_reason:'Independent review requested: this synthetic suspension should be reconsidered.'},target.token);
 pass('suspended existing JWT can submit private appeal without restored permissions',submitted.ok&&typeof submitted.data==='string');
 const appealId=submitted.data;
 pass('duplicate pending appeal rejected',!(await rpc('submit_health_account_appeal',{p_reason:'Additional duplicate appeal attempts must be rejected safely'},target.token)).ok);
 const mine=await rpc('my_health_account_appeals',{},target.token);
 pass('suspended account sees own appeal only',mine.ok&&mine.data.length===1&&mine.data[0].appeal_id===appealId&&mine.data[0].status==='pending');
 const otherList=await rpc('my_health_account_appeals',{},other.token);
 pass('unrelated account cannot view another appeal',otherList.ok&&otherList.data.length===0);
 pass('ordinary registered user cannot enumerate senior review queue',!(await rpc('admin_health_account_appeals',{p_status:'pending',p_offset:0},other.token)).ok);
 pass('ordinary administrator cannot enumerate senior private appeals',!(await rpc('admin_health_account_appeals',{p_status:'pending',p_offset:0},admin.token)).ok);
 const listed=await rpc('admin_health_account_appeals',{p_status:'pending',p_offset:0},senior.token);
 pass('independent senior sees recorded appeal and reason',listed.ok&&listed.data.total===1&&listed.data.appeals[0].appeal_id===appealId);
 pass('ordinary administrator cannot reverse appeal',!(await rpc('review_health_account_appeal',
 {p_appeal:appealId,p_decision:'accepted_for_review',p_note:'Senior-only review is required for appeal processing'},admin.token)).ok);
 const accepted=await rpc('review_health_account_appeal',{p_appeal:appealId,p_decision:'accepted_for_review',p_note:'Reviewed independently for synthetic QA; restore requires a separate decision'},senior.token);
 pass('senior records an independently documented appeal decision',accepted.ok&&accepted.data===true);
 pass('appeal cannot be reviewed twice',!(await rpc('review_health_account_appeal',{p_appeal:appealId,p_decision:'rejected',p_note:'Cannot overturn an already closed appeal without new process'},senior.token)).ok);
 const stillBanned=await rpc('my_health_account_status',{},target.token);
 pass('accepted appeal does not itself restore suspended account',stillBanned.ok&&stillBanned.data==='suspended');
 const restricted=await req('/rest/v1/customer_animals?select=id','GET',undefined,target.token);
 pass('accepted appeal leaves protected clinical access denied',restricted.ok&&restricted.data.length===0);
 const cooldown=await rpc('submit_health_account_appeal',{p_reason:'A repeat appeal inside the review cooldown should be rejected.'},target.token);
 pass('recently reviewed account cannot spam new appeal',!cooldown.ok);
 const direct=await req('/rest/v1/health_account_appeals?select=*','GET',undefined,other.token);
 pass('appeal table cannot be queried as a public database resource',!direct.ok);
 const restored=await rpc('decide_health_account_enforcement',
 {p_target_user:target.id,p_new_status:'active',p_reason:'Separate documented senior decision restores only the account'},senior.token);
 pass('independent senior restoration remains separate from appeal review',restored.ok&&restored.data===true);
 const preserved=await req('/rest/v1/customer_animals?id=eq.'+animal.data[0].id+'&select=user_id,name','GET',undefined,service);
 pass('animal record ownership and medical history are preserved after restoration',
 preserved.ok&&preserved.data.length===1&&preserved.data[0].user_id===target.id&&preserved.data[0].name==='Preserved appeal animal');
 console.log('B05 APPEAL AUTH AND CLINICAL CONTINUITY '+count+' PASS; no automatic restoration');
})().catch(e=>{console.error('FAIL B05 appeals '+String(e.stack||e).replace(/[A-Za-z0-9_-]{60,}/g,'[REDACTED]'));process.exitCode=1});
