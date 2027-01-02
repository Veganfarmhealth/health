/* A-11 Trust: authenticated local GoTrue & disposable Postgres only. No hosted calls. */
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase auth credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted trust QA prohibited');
let count=0;function check(name,yes){assert.ok(yes,name);console.log('PASS A11 TRUST '+name);count++}
async function api(path,method='GET',payload,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
 Prefer:'return=representation',...(payload===undefined?{}:{'Content-Type':'application/json'})},
 ...(payload===undefined?{}:{body:JSON.stringify(payload)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>api('/rest/v1/rpc/'+name,'POST',args,token);
async function person(label){
 const email='qa-a11-trust-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(a.ok);const s=await api('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(s.ok&&s.data?.access_token);return{id:a.data.id,email,password,token:s.data.access_token};
}
(async()=>{
 const [owner,other,admin,doctor,reviewer]=await Promise.all(['owner','other','admin','doctor','reviewer'].map(person));
 const role=await api('/rest/v1/admin_users','POST',{user_id:admin.id},service);assert.ok(role.ok);
 const independentRole=await api('/rest/v1/admin_users','POST',{user_id:reviewer.id},service);assert.ok(independentRole.ok);
 const adminAal1=admin.token;
 await Promise.all([upgradeToAal2(admin,anon),upgradeToAal2(reviewer,anon)]);
 check('password-only admin cannot suspend accounts',!(await rpc('decide_health_account_enforcement',{p_target_user:owner.id,p_new_status:'suspended',p_reason:'AAL1 negative auth test'},adminAal1)).ok);
 check('anonymous reliability access denied',!(await rpc('a11_my_reliability',{},anon)).ok);
 const initial=await rpc('a11_my_reliability',{},owner.token);
 check('initial score 60 neutral with no automatic deductions',initial.ok&&initial.data.score===60&&initial.data.classification==='neutral'&&initial.data.automatic_deductions_enabled===false&&initial.data.emergency_eligibility_unchanged===true);
 const history=await rpc('a11_my_reliability_history',{},owner.token);
 check('new customer has no trust history',history.ok&&history.data.length===0);
 const forged=await api('/rest/v1/a11_trust_events?select=*','GET',undefined,owner.token);
 check('private trust ledger not exposed to customer REST',!forged.ok);
 const ev={p_subject:owner.id,p_kind:'customer',p_appointment:null,p_event_kind:'manual_correction',p_delta:-5,
 p_evidence:'Synthetic human-reviewed account adjustment for isolated QA, no real penalty'};
 check('customer cannot assign score events',!(await rpc('a11_admin_record_reliability',ev,owner.token)).ok);
 check('another ordinary user cannot assign score events',!(await rpc('a11_admin_record_reliability',ev,other.token)).ok);
 check('cannot claim doctor failure is customer penalty',!(await rpc('a11_admin_record_reliability',
 {...ev,p_event_kind:'verified_professional_no_show'},admin.token)).ok);
 check('customer no-show requires actual appointment and recorded status',!(await rpc('a11_admin_record_reliability',
 {...ev,p_event_kind:'verified_customer_no_show'},admin.token)).ok);
 const recorded=await rpc('a11_admin_record_reliability',ev,admin.token);
 check('independent admin can record evidence-backed manual correction',recorded.ok&&/^[0-9a-f-]{36}$/.test(recorded.data));
 const score=await rpc('a11_my_reliability',{},owner.token);
 check('customer observes updated 55 neutral',score.ok&&score.data.score===55&&score.data.classification==='neutral');
 const combined=await rpc('vfh_my_trust_score',{},owner.token);
 check('existing Trust Score page reflects independent correction',combined.ok&&combined.data?.score===55&&combined.data?.classification==='Neutral reliability');
 const overview=await rpc('a11_my_care_overview',{},owner.token);
 check('care overview agrees with reliability ledger after correction',overview.ok&&overview.data?.trust_score===55&&overview.data?.classification==='neutral');
 const foreign=await rpc('a11_my_reliability_history',{},other.token);
 check('other user history remains empty',foreign.ok&&foreign.data?.length===0);
 check('cannot appeal another account event',!(await rpc('a11_appeal_reliability_event',
 {p_event:recorded.data,p_reason:'Other person may not appeal an unrelated event'},other.token)).ok);
 const appeal=await rpc('a11_appeal_reliability_event',{p_event:recorded.data,
 p_reason:'Synthetic test dispute requires independent human review of adjustment'},owner.token);
 check('owner appeals negative score event',appeal.ok&&/^[0-9a-f-]{36}$/.test(appeal.data));
 check('same event cannot be appealed twice',!(await rpc('a11_appeal_reliability_event',{p_event:recorded.data,
 p_reason:'Duplicate synthetic trust-score adjustment appeal'},owner.token)).ok);
 const pending=await rpc('a11_my_reliability',{},owner.token);
 check('pending appeal is visible to owner',pending.ok&&pending.data.pending_appeals===1);
 const decide={p_appeal:appeal.data,p_accept:true,p_review_note:'Synthetic independent QA reviewer accepted mistaken deduction and reversed it'};
 check('nonadmin cannot decide an appeal',!(await rpc('a11_admin_review_reliability_appeal',decide,other.token)).ok);
 check('the adjustment author cannot decide its own appeal',!(await rpc('a11_admin_review_reliability_appeal',decide,admin.token)).ok);
 const approved=await rpc('a11_admin_review_reliability_appeal',decide,reviewer.token);
 check('independent admin records reversible appeal decision',approved.ok&&approved.data===true);
 const restored=await rpc('a11_my_reliability',{},owner.token);
 check('accepted appeal restores score to 60',restored.ok&&restored.data.score===60&&restored.data.pending_appeals===0);
 const afterAppeal=await rpc('vfh_my_trust_score',{},owner.token);
 check('legacy score reconciles accepted appeal reversal',afterAppeal.ok&&afterAppeal.data?.score===60&&afterAppeal.data?.history_count===2);
 const audit=await rpc('a11_my_reliability_history',{},owner.token);
 check('history preserves deduction and audited reversal',audit.ok&&audit.data?.length===2&&audit.data.some(x=>x.kind==='appeal_reversal'&&x.reversed_event_id===recorded.data));
 check('appeal decision cannot be replayed',!(await rpc('a11_admin_review_reliability_appeal',decide,reviewer.token)).ok);
 const doctorEvent=await rpc('a11_admin_record_reliability',{p_subject:doctor.id,p_kind:'doctor',p_appointment:null,
 p_event_kind:'manual_correction',p_delta:-10,p_evidence:'Synthetic doctor reliability ledger correction with independent review'},admin.token);
 check('doctor reliability events remain separate',doctorEvent.ok);
 check('doctor event does not change customer reliability',((await rpc('a11_my_reliability',{},owner.token)).data?.score)===60);
 const suspension=await rpc('decide_health_account_enforcement',{p_target_user:owner.id,
 p_new_status:'suspended',p_reason:'Synthetic trust QA verifies existing JWT authorization revocation'},admin.token);
 check('account restriction succeeds',suspension.ok&&suspension.data===true);
 check('suspended owner loses trust score RPC',!(await rpc('a11_my_reliability',{},owner.token)).ok);
 console.log('A11 TRUST QA '+count+' PASSED; no automatic deductions or care eligibility changes');
})().catch(e=>{console.error('FAIL A11 TRUST '+String(e.stack||e));process.exitCode=1});
