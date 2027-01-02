/* Feature 13 direct-API quarantine regression: genuine disposable local GoTrue and Storage. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials required');
let n=0;const check=(label,ok)=>{assert.ok(ok,label);n++;console.log('PASS quarantine '+label)};
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status};
}
async function user(){
 const email=randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const created=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(created.ok);
 const session=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(session.ok);
 return{id:created.data.id,token:session.data.access_token};
}
(async()=>{
 const [owner,other]=await Promise.all([user(),user()]);
 const animals=await api('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic quarantine QA',species:'Dog'},owner.token);
 assert.ok(animals.ok&&animals.data.length===1);
 const path=owner.id+'/'+animals.data[0].id+'/'+randomUUID()+'.pdf';
 const bytes=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n');
 const upload=await fetch(base+'/storage/v1/object/vfh-medical-private/'+path,{method:'POST',headers:{apikey:anon,Authorization:'Bearer '+owner.token,'Content-Type':'application/pdf'},body:bytes});
 check('owner may upload into private quarantine',upload.ok);
 const metadata={user_id:owner.id,animal_id:animals.data[0].id,storage_path:path,document_kind:'report',display_name:'Synthetic report',content_type:'application/pdf',file_size_bytes:bytes.length};
 const saved=await api('/rest/v1/animal_medical_documents?select=*','POST',metadata,owner.token);
 check('metadata defaults to pending',saved.ok&&saved.data?.[0]?.screening_status==='pending');
 const direct=token=>fetch(base+'/storage/v1/object/authenticated/vfh-medical-private/'+path,{headers:{apikey:anon,Authorization:'Bearer '+token}});
 check('owner cannot read pending bytes via direct API',!(await direct(owner.token)).ok);
 check('foreign account cannot read pending bytes',!(await direct(other.token)).ok);
 check('anonymous cannot read pending bytes',!(await direct(anon)).ok);
 const sign=token=>api('/storage/v1/object/sign/vfh-medical-private/'+path,'POST',{expiresIn:60},token);
 check('owner cannot mint signed URL for pending quarantine',!(await sign(owner.token)).ok);
 check('foreign account cannot mint signed URL for pending quarantine',!(await sign(other.token)).ok);
 check('anonymous cannot mint signed URL for pending quarantine',!(await sign(anon)).ok);
 const fakeCreate=await api('/rest/v1/animal_medical_documents?select=id','POST',{...metadata,storage_path:owner.id+'/'+animals.data[0].id+'/'+randomUUID()+'.pdf',screening_status:'cleared',scanner_evidence_id:'FAKE'},owner.token);
 check('client cannot insert fake scanner clearance',!fakeCreate.ok);
 const fakeUpdate=await api('/rest/v1/animal_medical_documents?id=eq.'+saved.data[0].id,'PATCH',{screening_status:'cleared',scanner_evidence_id:'FAKE'},owner.token);
 check('client cannot update own quarantine status',!fakeUpdate.ok);
 const current=await api('/rest/v1/animal_medical_documents?select=screening_status,scanner_evidence_id&id=eq.'+saved.data[0].id,'GET',undefined,owner.token);
 check('rejected forgery leaves pending state unchanged',current.ok&&current.data[0].screening_status==='pending'&&!current.data[0].scanner_evidence_id);
 const publicRead=await fetch(base+'/storage/v1/object/public/vfh-medical-private/'+path,{headers:{apikey:anon,Authorization:'Bearer '+anon}});
 check('public object download denied',!publicRead.ok);
 const removed=await fetch(base+'/storage/v1/object/vfh-medical-private',{method:'DELETE',headers:{apikey:anon,Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},body:JSON.stringify({prefixes:[path]})});
 check('owner can delete quarantined object through Storage API',removed.ok);
 check('deleted object still cannot be read',!(await direct(owner.token)).ok);
 console.log('FEATURE13 MEDICAL QUARANTINE AUTH TOTAL '+n+' PASSED; no actual malware scanner clearance');
})().catch(e=>{console.error('FAIL medical quarantine '+String(e.message||e));process.exitCode=1});
