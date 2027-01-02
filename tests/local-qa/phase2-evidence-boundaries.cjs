/* Phase 2 real disposable GoTrue/PostgREST/Storage authorization regression. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const url='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Local Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==url)throw Error('Hosted QA refused');
let count=0;function pass(label,ok){assert.ok(ok,label);console.log('PASS PHASE2 '+label);count++;}
async function req(path,method='GET',body,token=anon,bytes=false){
 const res=await fetch(url+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':bytes?'image/png':'application/json'})},...(body===undefined?{}:{body:bytes?body:JSON.stringify(body)})});
 let data;try{data=await res.json()}catch{data=null}return{ok:res.ok,status:res.status,data};
}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){
 const email='qa-phase2-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const created=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(created.ok);
 const session=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(session.ok&&session.data?.access_token);
 return{id:created.data.id,email,password,token:session.data.access_token};
}
(async()=>{
 const [owner,other,admin]=await Promise.all(['owner','other','admin'].map(user));
 assert.ok((await req('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const adminAal1=admin.token;
 await upgradeToAal2(admin,anon);
 pass('AAL1 rescue evidence administrator cannot suspend account',!(await rpc('decide_health_account_enforcement',{p_target_user:owner.id,p_new_status:'suspended',p_reason:'AAL1 cannot override rescue evidence security'},adminAal1)).ok);
 const animal=await rpc('register_ownerless_rescue_animal',{p_species:'Dog',p_label:'Synthetic Phase 2 rescue',p_nonce:randomUUID()},owner.token);
 assert.ok(animal.ok);
 const emergency=await rpc('vfh_request_rescue_emergency',{p_rescue:animal.data,p_urgency:'urgent',p_situation:'Synthetic isolated evidence boundary and privacy acceptance',p_pickup_area:'Synthetic Mumbai location'},owner.token);
 assert.ok(emergency.ok);const id=emergency.data,args={p_emergency:id,p_action:'list'};
 pass('anonymous evidence access denied',!(await rpc('can_access_vfh_rescue_evidence',args,anon)).ok);
 pass('coordinator evidence listing authorized',((await rpc('can_access_vfh_rescue_evidence',args,owner.token)).data)===true);
 pass('unrelated user evidence listing denied',((await rpc('can_access_vfh_rescue_evidence',args,other.token)).data)===false);
 pass('coordinator upload gate on active case',((await rpc('can_access_vfh_rescue_evidence',{...args,p_action:'upload'},owner.token)).data)===true);
 pass('foreign upload gate denied',((await rpc('can_access_vfh_rescue_evidence',{...args,p_action:'upload'},other.token)).data)===false);
 pass('service reservation RPC unavailable to authenticated user',!(await rpc('service_reserve_vfh_rescue_evidence',{p_actor:owner.id,p_emergency:id,p_key:randomUUID(),p_mime:'image/png',p_bytes:12,p_sha:'0'.repeat(64),p_description:'Synthetic metadata'},owner.token)).ok);
 pass('direct sensitive metadata table read denied',!(await req('/rest/v1/vfh_rescue_evidence?select=id','GET',undefined,owner.token)).ok);
 const bucket='vfh-rescue-evidence-private',path=id+'/'+randomUUID()+'.png';
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMB/DXemwAAAABJRU5ErkJggg==','base64');
 const fixture=await req('/storage/v1/object/'+bucket+'/'+path,'POST',png,service,true);assert.ok(fixture.ok,'Service-created real private storage object fixture');
 pass('owner direct private-object download denied',!(await req('/storage/v1/object/authenticated/'+bucket+'/'+path,'GET',undefined,owner.token)).ok);
 pass('foreign direct private-object download denied',!(await req('/storage/v1/object/authenticated/'+bucket+'/'+path,'GET',undefined,other.token)).ok);
 pass('owner signing existing evidence forbidden',!(await req('/storage/v1/object/sign/'+bucket+'/'+path,'POST',{expiresIn:60},owner.token)).ok);
 pass('admin browser account signing evidence forbidden',!(await req('/storage/v1/object/sign/'+bucket+'/'+path,'POST',{expiresIn:60},admin.token)).ok);
 pass('direct browser upload bypass forbidden',!(await req('/storage/v1/object/'+bucket+'/'+id+'/'+randomUUID()+'.png','POST',png,owner.token,true)).ok);
 const cancelled=await rpc('vfh_cancel_rescue_emergency',{p_emergency:id,p_reason:'Synthetic Phase 2 case ended'},owner.token);assert.ok(cancelled.ok);
 pass('closed case upload gate denied',((await rpc('can_access_vfh_rescue_evidence',{...args,p_action:'upload'},owner.token)).data)===false);
 const suspended=await rpc('decide_health_account_enforcement',{p_target_user:owner.id,p_new_status:'suspended',p_reason:'Synthetic Phase 2 enforcement revocation QA'},admin.token);assert.ok(suspended.ok);
 pass('suspended existing JWT loses evidence listing authorization',((await rpc('can_access_vfh_rescue_evidence',args,owner.token)).data)===false);
 console.log('PHASE2 EVIDENCE AUTH '+count+' PASSED; signed capability revocation, real Edge upload, malware screening, hosted QA and physical devices remain blocked');
})().catch(e=>{console.error('FAIL PHASE2 '+String(e.stack||e).replace(/[A-Za-z0-9_-]{48,}/g,'[REDACTED]'));process.exitCode=1});
