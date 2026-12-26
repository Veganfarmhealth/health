/* Clinical A Features 12+13: real local GoTrue authorization for per-animal caregiver recovery.
 * Synthetic data only. No hosted environment or medical diagnosis.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Local disposable Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Refuse hosted QA');
let n=0;function pass(name,yes){assert.ok(yes,name);n++;console.log('PASS animal caregiver '+name)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
 Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
 ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
 return{ok:r.ok,status:r.status,data};
}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
async function user(name){const email='qa-caregiver-animal-'+name+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok&&s.data.access_token);
 return{id:a.data.id,token:s.data.access_token};}
(async()=>{
 const [owner,caregiver,outsider,second]=await Promise.all(['owner','care','stranger','second'].map(user));
 const first=await req('/rest/v1/customer_animals?select=id','POST',
  [{name:'Synthetic Care Animal',species:'Dog'},{name:'Unrelated Owner Pet',species:'Cat'}],owner.token);
 assert.ok(first.ok&&first.data.length===2);const [animal,otherAnimal]=first.data.map(a=>a.id);
 const parameters={p_animal:animal,p_hours:24,p_confirm:true};
 pass('anonymous cannot invite',!(await rpc('invite_animal_caregiver',parameters,anon)).ok);
 pass('unrelated account cannot invite',!(await rpc('invite_animal_caregiver',parameters,outsider.token)).ok);
 pass('owner explicit confirmation required',!(await rpc('invite_animal_caregiver',{...parameters,p_confirm:false},owner.token)).ok);
 pass('owner cannot issue excessive duration',!(await rpc('invite_animal_caregiver',{...parameters,p_hours:169},owner.token)).ok);
 const invite=await rpc('invite_animal_caregiver',parameters,owner.token);
 pass('owner issues opaque time-limited invitation',invite.ok&&/^vfh-caregiver:v1:[0-9a-f]{48}$/.test(invite.data));
 const obs={p_animal:animal,p_appetite:'reduced',p_activity:'normal',p_symptoms:'Synthetic observed reduced appetite',p_note:'Non-diagnostic caregiver observation'};
 pass('caregiver cannot author before acceptance',!(await rpc('record_caregiver_recovery',obs,caregiver.token)).ok);
 pass('token must be expressly accepted',!(await rpc('accept_animal_caregiver_invitation',{p_token:invite.data,p_confirm:false},caregiver.token)).ok);
 pass('owner cannot accept own invitation',!(await rpc('accept_animal_caregiver_invitation',{p_token:invite.data,p_confirm:true},owner.token)).ok);
 const acc=await rpc('accept_animal_caregiver_invitation',{p_token:invite.data,p_confirm:true},caregiver.token);
 pass('actual caregiver accepts one-time secret with active JWT',acc.ok&&/^[0-9a-f-]{36}$/.test(acc.data));
 pass('one-time invitation cannot be replayed',!(await rpc('accept_animal_caregiver_invitation',{p_token:invite.data,p_confirm:true},second.token)).ok);
 const ownerView=await req('/rest/v1/animal_caregiver_grants?select=id,animal_id,caregiver_id&animal_id=eq.'+animal,'GET',undefined,owner.token);
 pass('current owner sees assigned caregiver without secret token',ownerView.ok&&ownerView.data.length===1&&ownerView.data[0].caregiver_id===caregiver.id);
 const hashLeak=await req('/rest/v1/animal_caregiver_grants?select=invitation_hash','GET',undefined,owner.token);
 pass('invitation hashes cannot be selected by owner',!hashLeak.ok);
 const unrelated=await req('/rest/v1/animal_caregiver_grants?select=id','GET',undefined,outsider.token);
 pass('unrelated account cannot enumerate grants',unrelated.ok&&unrelated.data.length===0);
 const inbox=await rpc('animal_caregiver_inbox',{},caregiver.token);
 pass('accepted caregiver sees only safe animal reference',inbox.ok&&inbox.data.length===1&&inbox.data[0].animal_label==='Synthetic Care Animal'&&inbox.data[0].animal_id===animal&&
  !('owner_id' in inbox.data[0])&&!('species' in inbox.data[0]));
 const strangerInbox=await rpc('animal_caregiver_inbox',{},outsider.token);
 pass('stranger inbox reveals no animals',strangerInbox.ok&&strangerInbox.data.length===0);
 const identity=await req('/rest/v1/customer_animals?select=id,name,notes','GET',undefined,caregiver.token);
 pass('caregiver cannot read owner animal identity table',identity.ok&&identity.data.length===0);
 const medical=await req('/rest/v1/animal_clinical_timeline?select=id','GET',undefined,caregiver.token);
 pass('caregiver has zero clinical timeline access',medical.ok&&medical.data.length===0);
 const docs=await req('/rest/v1/animal_medical_documents?select=id','GET',undefined,caregiver.token);
 pass('caregiver has zero medical document access',docs.ok&&docs.data.length===0);
 const photos=await req('/rest/v1/animal_identity_photos?select=animal_id','GET',undefined,caregiver.token);
 pass('caregiver cannot read private owner photo metadata',photos.ok&&photos.data.length===0);
 pass('caregiver cannot correct animal identity',!(await rpc('correct_animal_identity',{p_animal:animal,p_name:'Forged',p_species:'Dog',p_breed:null,p_age_months:null,p_dob:null,p_sex:null,p_marks:null},caregiver.token)).ok);
 pass('caregiver cannot write unrelated animal',!(await rpc('record_caregiver_recovery',{...obs,p_animal:otherAnimal},caregiver.token)).ok);
 pass('unauthorized observer cannot report',!(await rpc('record_caregiver_recovery',obs,outsider.token)).ok);
 pass('invalid appetite rejected',!(await rpc('record_caregiver_recovery',{...obs,p_appetite:'ill'},caregiver.token)).ok);
 const recorded=await rpc('record_caregiver_recovery',obs,caregiver.token);
 pass('caregiver writes attributable non-diagnostic recovery observation',recorded.ok&&/^[0-9a-f-]{36}$/.test(recorded.data));
 const ownerHistory=await req('/rest/v1/animal_recovery_updates?select=id,author_id,note&animal_id=eq.'+animal,
  'GET',undefined,owner.token);
 pass('owner sees exact authenticated caregiver authorship',ownerHistory.ok&&ownerHistory.data.length===1&&
  ownerHistory.data[0].author_id===caregiver.id&&ownerHistory.data[0].id===recorded.data);
 const recoveryAsCaregiver=await req('/rest/v1/animal_recovery_updates?select=id','GET',undefined,caregiver.token);
 pass('caregiver cannot read full animal recovery history',recoveryAsCaregiver.ok&&recoveryAsCaregiver.data.length===0);
 pass('caregiver cannot directly forge recovery rows',!(await req('/rest/v1/animal_recovery_updates','POST',{animal_id:animal,author_id:owner.id,appetite:'normal'},caregiver.token)).ok);
 const audit=await req('/rest/v1/animal_caregiver_audit?select=event_kind,actor_id','GET',undefined,owner.token);
 pass('owner can audit invitation, acceptance and observation',audit.ok&&['invited','accepted','recovery_reported'].every(action=>audit.data.some(x=>x.event_kind===action)));
 pass('unrelated account cannot revoke caregiver grant',!(await rpc('revoke_animal_caregiver',{p_grant:acc.data},outsider.token)).ok);
 const revoked=await rpc('revoke_animal_caregiver',{p_grant:acc.data},owner.token);
 pass('owner revokes active caregiver explicitly',revoked.ok&&revoked.data===true);
 pass('active JWT loses caregiver write immediately on revocation',!(await rpc('record_caregiver_recovery',obs,caregiver.token)).ok);
 const empty=await rpc('animal_caregiver_inbox',{},caregiver.token);
 pass('revocation hides animal from caregiver inbox',empty.ok&&empty.data.length===0);
 const retained=await req('/rest/v1/animal_recovery_updates?select=id','GET',undefined,owner.token);
 pass('owner retains previously submitted immutable observation',retained.ok&&retained.data.length===1);
 const secondInvitation=await rpc('invite_animal_caregiver',{...parameters,p_hours:1},owner.token);
 assert.ok(secondInvitation.ok);
 const pending=await req('/rest/v1/animal_caregiver_grants?select=id,accepted_at&animal_id=eq.'+animal,
  'GET',undefined,owner.token);const pendingId=pending.data.find(g=>g.accepted_at===null)?.id;
 assert.ok(pendingId);
 const expires=await req('/rest/v1/animal_caregiver_grants?id=eq.'+pendingId,'PATCH',
 {created_at:new Date(Date.now()-2*3600000).toISOString(),
  expires_at:new Date(Date.now()-3600000).toISOString()},service);
 assert.ok(expires.ok);
 pass('expired pending invitation cannot be accepted',!(await rpc('accept_animal_caregiver_invitation',{p_token:secondInvitation.data,p_confirm:true},second.token)).ok);
 const reader=await req('/rest/v1/animal_caregiver_audit?select=id','GET',undefined,outsider.token);
 pass('audit inaccessible to unrelated users',reader.ok&&reader.data.length===0);
 console.log('FEATURE12 ANIMAL CAREGIVER AND FEATURE13 RECOVERY: '+n+' AUTHENTICATED ASSERTIONS PASSED');
})().catch(err=>{console.error('FAIL animal caregiver '+String(err.stack||err));process.exitCode=1});
