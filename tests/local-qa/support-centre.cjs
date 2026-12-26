/* B07 support: genuine disposable GoTrue+RLS customer, admin and banned JWT. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const root='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Only isolated credentials accepted');if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error('Hosted QA prohibited');
let count=0;const pass=(name,ok)=>{assert.ok(ok,name);count++;console.log('PASS B07 support '+name)};
async function api(path,method='GET',body,token=anon){const r=await fetch(root+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});let data;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status}}
const rpc=(n,args,token)=>api('/rest/v1/rpc/'+n,'POST',args,token);
async function person(label){const email='qa-b07-support-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok&&a.data?.id);const b=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(b.ok&&b.data?.access_token);return{id:a.data.id,token:b.data.access_token};}
(async()=>{
 const [admin,owner,foreign]=await Promise.all(['admin','owner','foreign'].map(person));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const args={p_category:'technical',p_subject:'Synthetic support test',p_description:'Synthetic local-only support ticket, no private customer information.',p_request_key:randomUUID()};
 pass('anonymous cannot submit support ticket',!(await rpc('create_health_support_ticket',args,anon)).ok);
 pass('invalid subject cannot create ticket',!(await rpc('create_health_support_ticket',{...args,p_subject:'short',p_request_key:randomUUID()},owner.token)).ok);
 const created=await rpc('create_health_support_ticket',args,owner.token);
 pass('signed-in owner creates real unique ticket reference',created.ok&&/^VFH-S-[A-F0-9]{12}$/.test(created.data));
 const duplicate=await rpc('create_health_support_ticket',args,owner.token);
 pass('same idempotency key returns identical ticket without duplicates',duplicate.ok&&duplicate.data===created.data);
 const tickets=await api('/rest/v1/health_support_tickets?select=id,reference,owner_id,state','GET',undefined,owner.token);
 pass('owner has exactly one persisted ticket',tickets.ok&&tickets.data.length===1&&tickets.data[0].reference===created.data);
 const id=tickets.data[0].id;
 const foreignRows=await api('/rest/v1/health_support_tickets?select=id','GET',undefined,foreign.token);
 pass('cross-user ticket records stay private',foreignRows.ok&&foreignRows.data.length===0);
 const foreignMsgs=await api('/rest/v1/health_support_messages?select=id','GET',undefined,foreign.token);
 pass('foreign user has no customer or staff messages',foreignMsgs.ok&&foreignMsgs.data.length===0);
 const denied=await rpc('reply_health_support_ticket',{p_ticket:id,p_message:'Unlawful foreign reply'},foreign.token);
 pass('foreign account cannot reply to another ticket',!denied.ok);
 const reply=await rpc('reply_health_support_ticket',{p_ticket:id,p_message:'Customer message from genuine local Auth.'},owner.token);
 pass('owner can persist private ticket reply',reply.ok&&reply.data===true);
 const adminQueue=await rpc('admin_health_support_queue',{p_state:'open',p_reference:created.data,p_offset:0},admin.token);
 pass('authorized admin finds ticket via server-side search',adminQueue.ok&&adminQueue.data.total===1&&adminQueue.data.tickets[0].id===id);
 const ordinaryQueue=await rpc('admin_health_support_queue',{p_state:'',p_reference:'',p_offset:0},foreign.token);
 pass('ordinary user denied admin search',!ordinaryQueue.ok);
 const note=await rpc('admin_decide_health_support_ticket',{p_ticket:id,p_state:'pending',p_assigned_to:admin.id,p_private_note:'Private QA administrator review and verified assigned staff'},admin.token);
 pass('admin can assign authorized account and move to pending',note.ok&&note.data===true);
 pass('ordinary user cannot change state or private note',
 !(await rpc('admin_decide_health_support_ticket',{p_ticket:id,p_state:'closed',p_assigned_to:null,p_private_note:'Forbidden private state modification'},foreign.token)).ok);
 const history=await rpc('admin_health_support_private_history',{p_ticket:id},admin.token);
 pass('admin audit and private case note persist',history.ok&&history.data.notes.some(x=>x.note.includes('Private QA'))&&history.data.audit.some(x=>x.action==='state_changed'));
 pass('customer cannot retrieve private notes or audit',!(await rpc('admin_health_support_private_history',{p_ticket:id},owner.token)).ok);
 const outside=await api('/rest/v1/health_support_notes?select=*','GET',undefined,owner.token);
 pass('private notes not published as REST table',!outside.ok);
 const published=await api('/rest/v1/health_support_messages?select=author_kind,message','GET',undefined,owner.token);
 pass('owner reads only customer-visible messages',published.ok&&published.data.length===1&&!JSON.stringify(published.data).includes('Private QA'));
 const staff=await rpc('reply_health_support_ticket',{p_ticket:id,p_message:'Support administrator has reviewed the case.'},admin.token);
 pass('admin can send visible support reply',staff.ok&&staff.data===true);
 const closed=await rpc('admin_decide_health_support_ticket',{p_ticket:id,p_state:'closed',p_assigned_to:null,p_private_note:'Completed isolated support request resolution and closure'},admin.token);
 pass('admin closes ticket with private audit',closed.ok&&closed.data===true);
 pass('closed ticket rejects owner reply',!(await rpc('reply_health_support_ticket',{p_ticket:id,p_message:'Must not append after closure'},owner.token)).ok);
 const suspended=await rpc('decide_health_account_enforcement',{p_target_user:owner.id,p_new_status:'suspended',p_reason:'Synthetic QA restriction blocks open support API'},admin.token);
 assert.ok(suspended.ok);
 const existing=await api('/rest/v1/health_support_tickets?select=id','GET',undefined,owner.token);
 pass('suspended existing JWT cannot read its previous tickets',existing.ok&&existing.data.length===0);
 pass('suspended JWT cannot open new ticket',!(await rpc('create_health_support_ticket',{...args,p_request_key:randomUUID()},owner.token)).ok);
 pass('suspended JWT cannot reply through definer',!(await rpc('reply_health_support_ticket',{p_ticket:id,p_message:'Denied suspended reply'},owner.token)).ok);
 const preserved=await api('/rest/v1/health_support_tickets?select=reference,owner_id&id=eq.'+id,'GET',undefined,service);
 pass('support record and ownership survive suspension',preserved.ok&&preserved.data.length===1&&preserved.data[0].owner_id===owner.id);
 console.log('B07 SUPPORT '+count+' PASS genuine local Auth, RLS and support audit');
})().catch(e=>{console.error('FAIL B07 support '+String(e.stack||e).replace(/[A-Za-z0-9_-]{60,}/g,'[REDACTED]'));process.exitCode=1});
