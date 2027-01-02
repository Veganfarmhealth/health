/* B-05 Feature 17: real local Supabase Auth and verification-gated provider detail. */
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted DB forbidden');
let count=0;function pass(n,ok){assert.ok(ok,n);count++;console.log('PASS B05 provider detail '+n)}
async function req(p,m='GET',b,token=anon){const r=await fetch(base+p,{method:m,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(b===undefined?{}:{'Content-Type':'application/json'})},...(b===undefined?{}:{body:JSON.stringify(b)})});let data;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status}}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
async function user(name){const email='b05-network-'+name+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok);
const t=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(t.ok);return{id:u.data.id,email,password,token:t.data.access_token}}
(async()=>{
 const [admin,outsider]=await Promise.all(['admin','visitor'].map(user));
 assert.ok((await req('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 await upgradeToAal2(admin,anon);
 const now=new Date().toISOString();
 const clinic=await req('/rest/v1/clinics?select=id,name','POST',{
  name:'Synthetic B05 linked clinic',doctor_details:'Test only',address:'QA private road',
  city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
  latitude:19.0759,longitude:72.8777,consultation_fee_paise:0,services:['consultation'],
  species:['Dog'],doctor_name:'QA Vet',registration_number:'QA-B05-LINK',
  registration_authority:'Local QA',qualifications:'QA',identity_checked_at:now,
  registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,
  verification_status:'approved',active:true,published:true
 },service);assert.ok(clinic.ok&&clinic.data?.length===1);
 const id=clinic.data[0].id;
 const args={p_category:'veterinary_hospital',p_name:'Synthetic B05 network provider',p_address:'QA network address',p_city:'Mumbai',p_state:'Maharashtra',p_pin:'400001',p_phone:'9898989898',p_website:'',p_description:'Disposable QA provider only',p_species:['Dog'],p_capabilities:['consultation']};
 pass('unassigned user cannot create a verified provider',!(await rpc('network_create_provider',args,outsider.token)).ok);
 const made=await rpc('network_create_provider',args,admin.token);
 assert.ok(made.ok&&typeof made.data==='string','Genuine admin created provider');
 const pid=made.data;
 const hidden=await rpc('public_verified_network_provider',{p_provider:pid},anon);
 pass('unverified provider is not exposed by public detail',hidden.ok&&hidden.data.available===false&&Object.keys(hidden.data).length===1);
 const impossible=await rpc('network_review_clinic_link',{p_provider:pid,p_clinic:id,p_approve:true,p_evidence:'Unverified source cannot be linked'},admin.token);
 pass('unapproved network provider cannot establish verified clinic affiliation',!impossible.ok);
 const reviewed=await rpc('network_review_provider',{p_id:pid,p_approve:true,p_note:'Independent synthetic verification only for isolated QA'},admin.token);
 assert.ok(reviewed.ok&&reviewed.data===true);
 const unlinked=await rpc('public_verified_network_provider',{p_provider:pid},anon);
 pass('approved directory profile visible without invented clinic affiliation',unlinked.ok&&unlinked.data.available===true&&unlinked.data.verified_clinics.length===0);
 const bad=await rpc('network_review_clinic_link',{p_provider:pid,p_clinic:id,p_approve:true,p_evidence:'Attempt unauthorized linking'},outsider.token);
 pass('unassigned account cannot independently verify clinic link',!bad.ok);
 const linked=await rpc('network_review_clinic_link',{p_provider:pid,p_clinic:id,p_approve:true,p_evidence:'Synthetic independent clinic relationship confirmed for QA'},admin.token);
 pass('administrator records verified link evidence server-side',linked.ok&&linked.data===true);
 const publicResult=await rpc('public_verified_network_provider',{p_provider:pid},anon);
 pass('anonymous visitor sees one current verified clinic affiliation',publicResult.ok&&publicResult.data.available===true&&publicResult.data.verified_clinics.length===1&&publicResult.data.verified_clinics[0].clinic_id===id);
 pass('public detail excludes private link evidence and administrator identity',!JSON.stringify(publicResult.data).includes('Synthetic independent clinic relationship')&&!JSON.stringify(publicResult.data).includes(admin.id)&&!('evidence_note' in publicResult.data));
 pass('public detail excludes private medical or patient information',!('patient' in publicResult.data)&&!('receipt_hash' in publicResult.data)&&!('appointment_id' in publicResult.data));
 const revoke=await rpc('network_review_clinic_link',{p_provider:pid,p_clinic:id,p_approve:false,p_evidence:'Synthetic independent clinic link revoked by QA'},admin.token);
 pass('administrator can revoke verified affiliation',revoke.ok&&revoke.data===true);
 const after=await rpc('public_verified_network_provider',{p_provider:pid},anon);
 pass('revoked affiliation is immediately hidden from public provider details',after.ok&&after.data.verified_clinics.length===0);
 const unpublished=await rpc('network_set_provider_active',{p_id:pid,p_active:false},admin.token);
 pass('administrator can unpublish approved network provider',unpublished.ok&&unpublished.data===true);
 const gone=await rpc('public_verified_network_provider',{p_provider:pid},anon);
 pass('suspended public provider cannot appear verified',gone.ok&&gone.data.available===false);
 const suspend=await rpc('decide_health_account_enforcement',{p_target_user:outsider.id,p_new_status:'suspended',p_reason:'Isolated QA confirms banned session cannot bypass public definer gate'},admin.token);
 assert.ok(suspend.ok,'temporary suspension fixture');
 pass('suspended existing JWT denied definer provider detail',
   !(await rpc('public_verified_network_provider',{p_provider:pid},outsider.token)).ok);
 console.log('B05 NETWORK PUBLIC DETAILS '+count+' PASS; genuine local Auth and approved provider-clinic links');
})().catch(e=>{console.error('FAIL B05 network detail '+String(e.stack||e).replace(/[A-Za-z0-9_-]{60,}/g,'[REDACTED]'));process.exitCode=1});
