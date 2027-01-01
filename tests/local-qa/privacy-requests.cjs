/* B07 Privacy request lifecycle with real disposable Supabase and JWT RLS. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const root='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error('Hosted DB prohibited');
let count=0;function pass(n,ok){assert.ok(ok,n);count++;console.log('PASS B07 privacy '+n)}
async function api(path,method='GET',body,token=anon){const res=await fetch(root+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});let data;try{data=await res.json()}catch{}return{ok:res.ok,data,status:res.status}}
const rpc=(n,args,token)=>api('/rest/v1/rpc/'+n,'POST',args,token);
async function user(prefix){const email='b07-privacy-'+prefix+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok&&a.data?.id);const b=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(b.ok);return{id:a.data.id,token:b.data.access_token,email,password}}
(async()=>{
 const [admin,owner,outsider]=await Promise.all(['admin','owner','other'].map(user));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const input={p_kind:'account_deletion',p_details:'Please review this synthetic account for lawful data deletion.'};
 pass('anonymous account cannot create privacy request',!(await rpc('create_health_privacy_request',input,anon)).ok);
 pass('invalid request type denied',!(await rpc('create_health_privacy_request',{p_kind:'instant_delete',p_details:input.p_details},owner.token)).ok);
 const submitted=await rpc('create_health_privacy_request',input,owner.token);
 pass('owner submits request and receives actual tracking reference',submitted.ok&&/^VFH-P-[A-F0-9]{12}$/.test(submitted.data));
 const ownerRows=await api('/rest/v1/health_privacy_requests?select=id,reference,owner_id,state,request_kind','GET',undefined,owner.token);
 pass('owner sees persisted pending deletion request',ownerRows.ok&&ownerRows.data.length===1&&ownerRows.data[0].state==='pending');
 const id=ownerRows.data[0].id;
 const foreign=await api('/rest/v1/health_privacy_requests?select=id','GET',undefined,outsider.token);
 pass('cross-account request history private',foreign.ok&&foreign.data.length===0);
 pass('duplicate open request of same category blocked',!(await rpc('create_health_privacy_request',input,owner.token)).ok);
 pass('ordinary user cannot read admin review queue',!(await rpc('admin_health_privacy_queue',{p_state:'pending',p_offset:0},outsider.token)).ok);
 const adminAal1=admin.token;
 const queueAtAal1=await rpc('admin_health_privacy_queue',{p_state:'pending',p_offset:0},adminAal1);
 pass('AAL1 platform administrator denied private request queue',!queueAtAal1.ok&&queueAtAal1.data?.code==='42501');
 const directAtAal1=await api('/rest/v1/health_privacy_requests?select=id&owner_id=eq.'+owner.id,'GET',undefined,adminAal1);
 pass('AAL1 administrator cannot bypass private queue through table read',directAtAal1.ok&&directAtAal1.data?.length===0);
 const decisionAtAal1=await rpc('admin_decide_health_privacy_request',{p_request:id,p_decision:'reviewing',p_reason:'Password-only administrator cannot make a privacy decision'},adminAal1);
 pass('AAL1 administrator denied decision RPC',!decisionAtAal1.ok&&decisionAtAal1.data?.code==='42501');
 await upgradeToAal2(admin,anon);

 const queue=await rpc('admin_health_privacy_queue',{p_state:'pending',p_offset:0},admin.token);
 pass('admin queue sees documented request',queue.ok&&queue.data.requests.some(x=>x.id===id));
 pass('foreign customer cannot cancel request',!(await rpc('cancel_health_privacy_request',{p_request:id},outsider.token)).ok);
 pass('foreign customer cannot review request',!(await rpc('admin_decide_health_privacy_request',{p_request:id,p_decision:'approved',p_reason:'Unauthorized reviewer cannot approve deletion'},outsider.token)).ok);
 const review=await rpc('admin_decide_health_privacy_request',{p_request:id,p_decision:'reviewing',p_reason:'Independent identity and medical retention evaluation required'},admin.token);
 pass('admin starts independent privacy review',review.ok&&review.data===true);
 const approved=await rpc('admin_decide_health_privacy_request',{p_request:id,p_decision:'approved',p_reason:'Synthetic request review approved, no actual deletion performed'},admin.token);
 pass('documented administrator approves intake without deleting data',approved.ok&&approved.data===true);
 const completed=await rpc('admin_decide_health_privacy_request',{p_request:id,p_decision:'completed',p_reason:'Attempt to falsely claim deletion completed is prohibited'},admin.token);
 pass('account deletion cannot be marked completed before independent retention execution',!completed.ok);
 const state=await api('/rest/v1/health_privacy_requests?select=state&id=eq.'+id,'GET',undefined,owner.token);
 pass('owner still sees approved not completed',state.ok&&state.data[0].state==='approved');
 pass('owner cannot cancel approved deletion request',!(await rpc('cancel_health_privacy_request',{p_request:id},owner.token)).ok);
 const correction=await rpc('create_health_privacy_request',{p_kind:'data_correction',p_details:'Correct my synthetic contact preference, verified by independent staff.'},owner.token);
 assert.ok(correction.ok);
 const otherRows=await api('/rest/v1/health_privacy_requests?select=id,request_kind&request_kind=eq.data_correction','GET',undefined,owner.token);
 const cancel=await rpc('cancel_health_privacy_request',{p_request:otherRows.data[0].id},owner.token);
 pass('owner may cancel pending correction request',cancel.ok&&cancel.data===true);
 const after=await api('/rest/v1/health_privacy_requests?select=state&id=eq.'+otherRows.data[0].id,'GET',undefined,owner.token);
 pass('owner cancellation state persists',after.ok&&after.data[0].state==='cancelled');
 const direct=await api('/rest/v1/health_privacy_audit?select=*','GET',undefined,owner.token);
 pass('private audit not exposed as public REST table',!direct.ok);
 const blocked=await rpc('decide_health_account_enforcement',{p_target_user:owner.id,p_new_status:'suspended',p_reason:'Synthetic suspended user privacy access regression'},admin.token);
 assert.ok(blocked.ok);
 const oldToken=await api('/rest/v1/health_privacy_requests?select=id','GET',undefined,owner.token);
 pass('suspended existing JWT cannot read privacy requests',oldToken.ok&&oldToken.data.length===0);
 pass('suspended JWT cannot create new request',!(await rpc('create_health_privacy_request',{p_kind:'data_access',p_details:'Forbidden suspended account privacy submission'},owner.token)).ok);
 const retained=await api('/rest/v1/health_privacy_requests?select=owner_id,state&id=eq.'+id,'GET',undefined,service);
 pass('restriction does not delete request or owner identity',retained.ok&&retained.data.length===1&&retained.data[0].owner_id===owner.id&&retained.data[0].state==='approved');
 console.log('B07 PRIVACY '+count+' PASS genuine local JWT/RLS; account deletion not executed');
})().catch(err=>{console.error('FAIL B07 privacy '+String(err.stack||err).replace(/[A-Za-z0-9_-]{60,}/g,'[REDACTED]'));process.exitCode=1});
