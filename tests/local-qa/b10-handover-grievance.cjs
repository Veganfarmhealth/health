/* B10 Stage3 isolated auth: grievances and handover cannot be forged. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const root='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error('Hosted test refused');
let n=0;function pass(name,ok){assert.ok(ok,name);console.log('PASS B10 HANDOVER '+name);n++}
async function api(path,method='GET',payload,token=anon){const response=await fetch(root+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(payload===undefined?{}:{'Content-Type':'application/json'})},...(payload===undefined?{}:{body:JSON.stringify(payload)})});const raw=await response.text();let data;try{data=JSON.parse(raw)}catch{data=raw}return{ok:response.ok,data,status:response.status}}
const rpc=(name,p,token)=>api('/rest/v1/rpc/'+name,'POST',p,token);
async function user(label){const email='qa-b10-stage3-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();const created=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(created.ok);const auth=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(auth.ok);return{id:created.data.id,token:auth.data.access_token}}
(async()=>{
const [owner,other,admin]=await Promise.all(['owner','other','admin'].map(user));assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
const animal=await rpc('register_ownerless_rescue_animal',{p_species:'Dog',p_label:'Synthetic stage 3 rescue',p_nonce:randomUUID()},owner.token);assert.ok(animal.ok);
const req=await rpc('vfh_request_rescue_emergency',{p_rescue:animal.data,p_urgency:'urgent',p_situation:'Synthetic test rescue for private handover checks',p_pickup_area:'Synthetic Mumbai area'},owner.token);assert.ok(req.ok);const id=req.data;
pass('anonymous cannot read case history',!(await rpc('vfh_my_rescue_case_history',{p_emergency:id},anon)).ok);
pass('other user cannot read private history',!(await rpc('vfh_my_rescue_case_history',{p_emergency:id},other.token)).ok);
const history=await rpc('vfh_my_rescue_case_history',{p_emergency:id},owner.token);
pass('rescue coordinator obtains private Animal Health ID linked history',history.ok&&history.data.rescue_id===animal.data&&history.data.events.length===1);
const grievance={p_emergency:id,p_reason:'Synthetic verified grievance regarding rescue coordination response'};
pass('unauthorized user cannot open a rescue grievance',!(await rpc('vfh_submit_rescue_grievance',grievance,other.token)).ok);
const reported=await rpc('vfh_submit_rescue_grievance',grievance,owner.token);
pass('owner creates a private grievance',reported.ok&&typeof reported.data==='string');
pass('duplicate grievance for same case and reporter denied',!(await rpc('vfh_submit_rescue_grievance',grievance,owner.token)).ok);
pass('ordinary user cannot review grievance',!(await rpc('vfh_admin_review_rescue_grievance',{p_grievance:reported.data,p_decision:'resolved',p_note:'Unauthorized synthetic grievance adjudication'},other.token)).ok);
pass('admin cannot handover case without actual provider assignment',!(await rpc('vfh_admin_propose_rescue_handover',{p_emergency:id,p_clinic:randomUUID(),p_reason:'Synthetic handover before verified assignment'},admin.token)).ok);
const reviewed=await rpc('vfh_admin_review_rescue_grievance',{p_grievance:reported.data,p_decision:'reviewing',p_note:'Synthetic independent review initiated with documented case evidence'},admin.token);
pass('independent admin records grievance investigation',reviewed.ok&&reviewed.data===true);
const finalized=await rpc('vfh_admin_review_rescue_grievance',{p_grievance:reported.data,p_decision:'resolved',p_note:'Synthetic independent review resolved with documented test rationale'},admin.token);
pass('independent admin completes grievance review',finalized.ok&&finalized.data===true);
pass('closed grievance review cannot be replayed',!(await rpc('vfh_admin_review_rescue_grievance',{p_grievance:reported.data,p_decision:'resolved',p_note:'Synthetic repeated review is disallowed'},admin.token)).ok);
const scoped=await rpc('vfh_my_rescue_case_history',{p_emergency:id},owner.token);
pass('reporter sees own updated grievance status',scoped.ok&&scoped.data.grievances.some(g=>g.id===reported.data&&g.status==='resolved'));
pass('direct REST cannot enumerate grievance details',!(await api('/rest/v1/vfh_rescue_grievances?select=*','GET',undefined,owner.token)).ok);
pass('private evidence metadata has no customer REST read',!(await api('/rest/v1/vfh_rescue_evidence?select=*','GET',undefined,owner.token)).ok);
console.log('B10 STAGE3 AUTH QA '+n+' PASSED; no external dispatch, evidence upload or clinic receipt claimed');
})().catch(e=>{console.error('FAIL B10 STAGE3 '+String(e.stack||e));process.exitCode=1});
