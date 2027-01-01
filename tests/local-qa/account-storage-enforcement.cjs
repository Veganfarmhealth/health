/* B05 genuine local Auth JWT and private Supabase Storage enforcement. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted DB prohibited');
let count=0;function pass(n,v){assert.ok(v,n);count++;console.log('PASS B05 storage '+n)}
async function req(path,method='GET',body,token=anon,contentType='application/json'){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,'Content-Type':contentType,Prefer:'return=representation'},...(body===undefined?{}:{body:contentType==='application/json'?JSON.stringify(body):body})});
 let data;try{data=await r.clone().json()}catch{data=await r.text()}return{ok:r.ok,status:r.status,data};}
const rpc=(name,args,token)=>req('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){const email='b05-storage-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok&&u.data.id);
const t=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(t.ok);return{id:u.data.id,token:t.data.access_token,email,password};}
(async()=>{
 const [admin,owner,outsider]=await Promise.all(['admin','owner','outsider'].map(user));
 assert.ok((await req('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 await upgradeToAal2(admin,anon);
 const animal=await req('/rest/v1/customer_animals?select=id','POST',{user_id:owner.id,name:'Synthetic medical privacy case',species:'Dog'},owner.token);
 assert.ok(animal.ok&&animal.data.length===1);
 const path=owner.id+'/'+animal.data[0].id+'/'+randomUUID()+'.pdf';
 const owned=await rpc('vfh_medical_object_owned',{p_path:path},owner.token);
 pass('active owner validated against existing private medical path',owned.ok&&owned.data===true);
 pass('unrelated authenticated user cannot claim medical object',
  (await rpc('vfh_medical_object_owned',{p_path:path},outsider.token)).data===false);
 pass('anonymous cannot call private ownership helper',
  !(await rpc('vfh_medical_object_owned',{p_path:path},anon)).ok);
 const pdf=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n');
 const object='/storage/v1/object/vfh-medical-private/'+path;
 const upload=await req(object,'POST',pdf,owner.token,'application/pdf');
 pass('active owner can upload synthetic private medical object through actual Storage API',upload.ok);
 const download='/storage/v1/object/authenticated/vfh-medical-private/'+path;
 // Quarantine is intentionally fail-closed. Upload alone must never allow
 // medical byte download without independently trusted scanner clearance.
 const quarantined=await req(download,'GET',undefined,owner.token);
 pass('newly uploaded pending medical file cannot be downloaded before trusted screening',!quarantined.ok);
 const metadata=await req('/rest/v1/animal_medical_documents?select=id','POST',{
  user_id:owner.id,animal_id:animal.data[0].id,storage_path:path,
  document_kind:'report',display_name:'Synthetic local scanner test only',
  content_type:'application/pdf',file_size_bytes:pdf.length
 },owner.token);
 assert.ok(metadata.ok&&metadata.data?.length===1,'Genuine owner metadata remains pending');
 const screenedAt=new Date().toISOString();
 const scanner=await req('/rest/v1/animal_medical_documents?id=eq.'+metadata.data[0].id,'PATCH',{
  screening_status:'cleared',scanner_evidence_id:'SYNTHETIC-LOCAL-QA-'+randomUUID(),
  screened_at:screenedAt,cleared_at:screenedAt
 },service);
 pass('trusted local service-role fixture records explicit synthetic scanner clearance',scanner.ok);
 const cleared=await req(download,'GET',undefined,owner.token);
 pass('active owner can retrieve independently cleared private Storage object',cleared.ok);
 pass('unrelated account cannot download private Storage object',
  !(await req(download,'GET',undefined,outsider.token)).ok);
 pass('anonymous cannot download private Storage object',
  !(await req(download,'GET',undefined,anon)).ok);
 const suspend=await rpc('decide_health_account_enforcement',
 {p_target_user:owner.id,p_new_status:'suspended',p_reason:'Local Storage existing-token restriction test with synthetic medical file'},admin.token);
 assert.ok(suspend.ok&&suspend.data===true);
 const ownedAfter=await rpc('vfh_medical_object_owned',{p_path:path},owner.token);
 pass('suspended existing JWT no longer satisfies private ownership RPC',
  ownedAfter.ok&&ownedAfter.data===false);
 pass('suspended existing JWT cannot download previously uploaded private file',
  !(await req(download,'GET',undefined,owner.token)).ok);
 pass('suspended existing JWT cannot upload another file',!(await req(
  '/storage/v1/object/vfh-medical-private/'+owner.id+'/'+animal.data[0].id+'/'+randomUUID()+'.pdf',
  'POST',pdf,owner.token,'application/pdf')).ok);
 const listing=await req('/storage/v1/object/list/vfh-medical-private','POST',{prefix:owner.id+'/'+animal.data[0].id+'/'},owner.token);
 pass('suspended JWT cannot list private Storage object names',!listing.ok||!Array.isArray(listing.data)||listing.data.length===0);
 const original=await req('/rest/v1/customer_animals?select=id,user_id&id=eq.'+animal.data[0].id,'GET',undefined,service);
 pass('suspension preserves animal ownership and medical continuity records',original.ok&&original.data.length===1&&original.data[0].user_id===owner.id);
 console.log('B05 STORAGE AUTH/GATE '+count+' PASS; signed URL revocation not assessed');
})().catch(e=>{console.error('FAIL B05 Storage '+String(e.stack||e).replace(/[A-Za-z0-9_-]{60,}/g,'[REDACTED]'));process.exitCode=1});
