/* Feature 13 Stage 1A: private, synthetic PDF bytes in disposable Supabase Storage.
 * All operations use genuine GoTrue JWTs, real Storage HTTP endpoints and PostgREST RLS.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const api='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase keys required');
let n=0;function pass(msg,ok){assert.ok(ok,msg);n++;console.log('PASS medical storage '+msg)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(api+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data=null;try{data=JSON.parse(raw)}catch{}return{ok:r.ok,status:r.status,data};
}
async function person(label){
 const email='vfh-medical-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok);
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok&&s.data?.access_token);
 return{id:u.data.id,token:s.data.access_token};
}
async function storage(path,method,token,body,mime='application/pdf'){
 return fetch(api+'/storage/v1/'+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token, ...(body?{'Content-Type':mime}:{})},...(body?{body}:{})});
}
(async()=>{
 const [owner,foreign]=await Promise.all([person('owner'),person('foreign')]);
 const a=await req('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic medical pet',species:'Dog'},owner.token);assert.ok(a.ok&&a.data.length===1);
 const b=await req('/rest/v1/customer_animals?select=*','POST',{name:'Other account animal',species:'Cat'},foreign.token);assert.ok(b.ok);
 const path=owner.id+'/'+a.data[0].id+'/'+randomUUID()+'.pdf';
 const fakePdf=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n','utf8');
 const uploaded=await storage('object/vfh-medical-private/'+path,'POST',owner.token,fakePdf);
 if(!uploaded.ok){
  const errorText=(await uploaded.text()).slice(0,850);
  console.error('LOCAL STORAGE UPLOAD FAILURE',uploaded.status,errorText.replace(/[A-Za-z0-9_-]{45,}/g,'[REDACTED]'));
  // Diagnostic only: run each predicate as the real authenticated PG role,
  // printing booleans (not tokens, prompts, patient contents or full file paths).
  try{
   const {execFileSync}=require('node:child_process');
   const checkSql=`begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','${owner.id}',true);
select set_config('request.jwt.claims','{"sub":"${owner.id}","role":"authenticated"}',true);
select (auth.uid()='${owner.id}'::uuid)::text||','||
 ((storage.foldername('${path}'))[1]='${owner.id}')::text||','||
 ((storage.foldername('${path}'))[2]='${a.data[0].id}')::text||','||
 ('${path}' ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}/[a-f0-9-]{36}\\.(pdf|jpg|png)
 pass('signed-in animal owner uploads synthetic private PDF',uploaded.ok);
 const self=await storage('object/authenticated/vfh-medical-private/'+path,'GET',owner.token);
 pass('owner can download exact synthetic bytes',self.ok&&Buffer.from(await self.arrayBuffer()).equals(fakePdf));
 const unauthorized=await storage('object/authenticated/vfh-medical-private/'+path,'GET',foreign.token);
 pass('different user cannot download',!unauthorized.ok);
 const noAuth=await storage('object/authenticated/vfh-medical-private/'+path,'GET',anon);
 pass('anonymous cannot download',!noAuth.ok);
 const publicUrl=await storage('object/public/vfh-medical-private/'+path,'GET',anon);
 pass('private bucket has no public URL',!publicUrl.ok);
 const forged=foreign.id+'/'+a.data[0].id+'/'+randomUUID()+'.pdf';
 const forbiddenUpload=await storage('object/vfh-medical-private/'+forged,'POST',foreign.token,fakePdf);
 pass('different user cannot store file under other animal ID',!forbiddenUpload.ok);
 const wrongFolder=owner.id+'/'+b.data[0].id+'/'+randomUUID()+'.pdf';
 const wrongAnimal=await storage('object/vfh-medical-private/'+wrongFolder,'POST',owner.token,fakePdf);
 pass('owner cannot upload to a different user animal',!wrongAnimal.ok);
 const badMime=owner.id+'/'+a.data[0].id+'/'+randomUUID()+'.pdf';
 const mimeDenied=await storage('object/vfh-medical-private/'+badMime,'POST',owner.token,Buffer.from('synthetic'),'text/plain');
 pass('bucket rejects unsupported MIME',!mimeDenied.ok);
 const doc={user_id:owner.id,animal_id:a.data[0].id,storage_path:path,document_kind:'report',
  display_name:'Synthetic test-only report',content_type:'application/pdf',file_size_bytes:fakePdf.length};
 const saved=await req('/rest/v1/animal_medical_documents?select=*','POST',doc,owner.token);
 pass('owner creates private metadata',saved.ok&&saved.data.length===1);
 const foreignRead=await req('/rest/v1/animal_medical_documents?select=id','GET',undefined,foreign.token);
 pass('foreign user cannot enumerate metadata',foreignRead.ok&&foreignRead.data.length===0);
 const anonymousRead=await req('/rest/v1/animal_medical_documents?select=id','GET',undefined,anon);
 pass('anonymous metadata read denied',!anonymousRead.ok);
 const metadataForgery=await req('/rest/v1/animal_medical_documents','POST',{...doc,user_id:foreign.id,storage_path:forged},foreign.token);
 pass('foreign owner cannot create forged metadata for another animal',!metadataForgery.ok);
 const update=await req('/rest/v1/animal_medical_documents?id=eq.'+saved.data[0].id,'PATCH',{user_id:foreign.id},owner.token);
 pass('metadata ownership cannot be reassigned by client',!update.ok);
 const remove=await storage('object/vfh-medical-private','DELETE',owner.token,JSON.stringify({prefixes:[path]}),'application/json');
 pass('owner deletes private object through Storage API',remove.ok);
 const unavailable=await storage('object/authenticated/vfh-medical-private/'+path,'GET',owner.token);
 pass('deleted object is no longer downloadable',!unavailable.ok);
 const metadataRemove=await req('/rest/v1/animal_medical_documents?id=eq.'+saved.data[0].id,'DELETE',undefined,owner.token);
 pass('owner deletes own document metadata',metadataRemove.ok);
 const gone=await req('/rest/v1/animal_medical_documents?select=id','GET',undefined,owner.token);
 pass('no owner metadata survives deletion',gone.ok&&gone.data.length===0);
 console.log('FEATURE13 PRIVATE MEDICAL STORAGE TOTAL '+n+' PASSED; local synthetic bytes only, no third-party sharing');
})().catch(e=>{console.error('FAIL medical document QA '+String(e.message||e).replace(/[a-f0-9]{48}/g,'[REDACTED]'));process.exitCode=1});
)::text||','||
 exists(select 1 from public.customer_animals where id='${a.data[0].id}'::uuid and user_id=auth.uid())::text;
rollback;`;
   const diagnostics=execFileSync('psql',['-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres','-At','-c',checkSql],{
    env:{...process.env,PGPASSWORD:'postgres'},encoding:'utf8'
   });
   console.error('LOCAL STORAGE RLS DIAGNOSTIC (auth,folder1,folder2,shape,owner): '+diagnostics.trim().split('\\n').filter(x=>/^(true|false)(,(true|false)){4}$/.test(x)).join(' | '));
  }catch(err){console.error('Local RLS diagnostic unavailable: '+String(err.message).slice(0,120));}
 }
 pass('signed-in animal owner uploads synthetic private PDF',uploaded.ok);
 const self=await storage('object/authenticated/vfh-medical-private/'+path,'GET',owner.token);
 pass('owner can download exact synthetic bytes',self.ok&&Buffer.from(await self.arrayBuffer()).equals(fakePdf));
 const unauthorized=await storage('object/authenticated/vfh-medical-private/'+path,'GET',foreign.token);
 pass('different user cannot download',!unauthorized.ok);
 const noAuth=await storage('object/authenticated/vfh-medical-private/'+path,'GET',anon);
 pass('anonymous cannot download',!noAuth.ok);
 const publicUrl=await storage('object/public/vfh-medical-private/'+path,'GET',anon);
 pass('private bucket has no public URL',!publicUrl.ok);
 const forged=foreign.id+'/'+a.data[0].id+'/'+randomUUID()+'.pdf';
 const forbiddenUpload=await storage('object/vfh-medical-private/'+forged,'POST',foreign.token,fakePdf);
 pass('different user cannot store file under other animal ID',!forbiddenUpload.ok);
 const wrongFolder=owner.id+'/'+b.data[0].id+'/'+randomUUID()+'.pdf';
 const wrongAnimal=await storage('object/vfh-medical-private/'+wrongFolder,'POST',owner.token,fakePdf);
 pass('owner cannot upload to a different user animal',!wrongAnimal.ok);
 const badMime=owner.id+'/'+a.data[0].id+'/'+randomUUID()+'.pdf';
 const mimeDenied=await storage('object/vfh-medical-private/'+badMime,'POST',owner.token,Buffer.from('synthetic'),'text/plain');
 pass('bucket rejects unsupported MIME',!mimeDenied.ok);
 const doc={user_id:owner.id,animal_id:a.data[0].id,storage_path:path,document_kind:'report',
  display_name:'Synthetic test-only report',content_type:'application/pdf',file_size_bytes:fakePdf.length};
 const saved=await req('/rest/v1/animal_medical_documents?select=*','POST',doc,owner.token);
 pass('owner creates private metadata',saved.ok&&saved.data.length===1);
 const foreignRead=await req('/rest/v1/animal_medical_documents?select=id','GET',undefined,foreign.token);
 pass('foreign user cannot enumerate metadata',foreignRead.ok&&foreignRead.data.length===0);
 const anonymousRead=await req('/rest/v1/animal_medical_documents?select=id','GET',undefined,anon);
 pass('anonymous metadata read denied',!anonymousRead.ok);
 const metadataForgery=await req('/rest/v1/animal_medical_documents','POST',{...doc,user_id:foreign.id,storage_path:forged},foreign.token);
 pass('foreign owner cannot create forged metadata for another animal',!metadataForgery.ok);
 const update=await req('/rest/v1/animal_medical_documents?id=eq.'+saved.data[0].id,'PATCH',{user_id:foreign.id},owner.token);
 pass('metadata ownership cannot be reassigned by client',!update.ok);
 const remove=await storage('object/vfh-medical-private','DELETE',owner.token,JSON.stringify({prefixes:[path]}),'application/json');
 pass('owner deletes private object through Storage API',remove.ok);
 const unavailable=await storage('object/authenticated/vfh-medical-private/'+path,'GET',owner.token);
 pass('deleted object is no longer downloadable',!unavailable.ok);
 const metadataRemove=await req('/rest/v1/animal_medical_documents?id=eq.'+saved.data[0].id,'DELETE',undefined,owner.token);
 pass('owner deletes own document metadata',metadataRemove.ok);
 const gone=await req('/rest/v1/animal_medical_documents?select=id','GET',undefined,owner.token);
 pass('no owner metadata survives deletion',gone.ok&&gone.data.length===0);
 console.log('FEATURE13 PRIVATE MEDICAL STORAGE TOTAL '+n+' PASSED; local synthetic bytes only, no third-party sharing');
})().catch(e=>{console.error('FAIL medical document QA '+String(e.message||e).replace(/[a-f0-9]{48}/g,'[REDACTED]'));process.exitCode=1});
