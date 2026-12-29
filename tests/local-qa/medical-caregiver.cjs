/* Feature 13 caregiver attachments: genuine isolated GoTrue, PostgREST, Storage RLS.
 * No real patient files, caregiver identities or production credentials used.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials required');
let count=0;function check(name,condition){assert.ok(condition,name);count++;console.log('PASS caregiver attachment '+name)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}
 return {ok:r.ok,status:r.status,data};
}
const rpc=(name,body,token)=>api('/rest/v1/rpc/'+name,'POST',body,token);
async function user(label){
 const email='qa-caregiver-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);
 assert.ok(u.ok,'Create synthetic auth user');
 const t=await api('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(t.ok&&t.data.access_token,'Issue genuine local JWT');
 return{id:u.data.id,token:t.data.access_token};
}
async function storage(path,method,token,body,mime='application/pdf'){
 const r=await fetch(base+'/storage/v1/'+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,...(body?{'Content-Type':mime}:{})},...(body?{body}:{})});
 return{ok:r.ok,status:r.status,bytes:r.ok?Buffer.from(await r.arrayBuffer()):Buffer.alloc(0)};
}

// Local disposable-DB fixture for post-screening RLS transitions, NOT a malware scan.
function localFixtureClear(id){
 if(!/^[0-9a-f-]{36}$/.test(id))throw Error('Invalid fixture UUID');
 const {execFileSync}=require('node:child_process');
 execFileSync('psql',['-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-c',"update public.animal_medical_documents set screening_status='cleared',scanner_evidence_id='LOCAL_SYNTHETIC_TEST_ONLY_NOT_SCANNED',screened_at=now(),cleared_at=now() where id='"+id+"'::uuid"],{env:{...process.env,PGPASSWORD:'postgres'},stdio:'ignore'});
}

(async()=>{
 const [owner,caregiver,other,foreignOwner]=await Promise.all(['owner','caregiver','stranger','other-owner'].map(user));
 const animal=await api('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic street dog',species:'Dog'},owner.token);
 assert.ok(animal.ok&&animal.data.length===1);const animalId=animal.data[0].id;
 const otherAnimal=await api('/rest/v1/customer_animals?select=*','POST',{name:'Unrelated synthetic animal',species:'Cat'},foreignOwner.token);
 assert.ok(otherAnimal.ok&&otherAnimal.data.length===1);
 const bytes=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n');
 async function addDocument(label){
  const path=owner.id+'/'+animalId+'/'+randomUUID()+'.pdf';
  const upload=await storage('object/vfh-medical-private/'+path,'POST',owner.token,bytes);
  assert.ok(upload.ok,'Owner creates private Storage object');
  const meta=await api('/rest/v1/animal_medical_documents?select=*','POST',{user_id:owner.id,animal_id:animalId,storage_path:path,document_kind:'report',display_name:label,content_type:'application/pdf',file_size_bytes:bytes.length},owner.token);
  assert.ok(meta.ok&&meta.data.length===1,'Owner creates document metadata');
  const pending=await storage('object/authenticated/vfh-medical-private/'+path,'GET',owner.token);
  assert.ok(!pending.ok,'Unscanned bytes cannot be downloaded');
  localFixtureClear(meta.data[0].id);
  return {id:meta.data[0].id,path};
 }
 const doc=await addDocument('Synthetic caregiver attachment'),unshared=await addDocument('Another private owner report');
 const download=(who,path=doc.path)=>storage('object/authenticated/vfh-medical-private/'+path,'GET',who.token);
 const inbox=(who)=>rpc('medical_caregiver_inbox',{},who.token);
 const issue=(who,document=doc.id,hours=12,confirm=true)=>rpc('medical_invite_caregiver',{p_document:document,p_hours:hours,p_confirm:confirm},who.token);
 const accept=(who,token,confirm=true)=>rpc('medical_accept_caregiver_invite',{p_token:token,p_confirm:confirm},who.token);
 check('anonymous cannot issue caregiver invitation',!(await issue({token:anon})).ok);
 check('unrelated customer cannot issue for owner document',!(await issue(other)).ok);
 check('caregiver cannot grant themselves access',!(await issue(caregiver)).ok);
 check('explicit owner authorization required',!(await issue(owner,doc.id,12,false)).ok);
 check('duration above 48 hours denied',!(await issue(owner,doc.id,72,true)).ok);
 check('caregiver initially has no shared records',(await inbox(caregiver)).data?.length===0);
 check('caregiver cannot access bytes before invitation',!(await download(caregiver)).ok);
 const invite=await issue(owner);
 check('owner issues one-document one-time invitation',invite.ok&&/^[0-9a-f-]{36}$/i.test(invite.data));
 const token=invite.data;
 check('caregiver cannot inspect unaccepted grant rows',(await api('/rest/v1/medical_caregiver_grants?select=id','GET',undefined,caregiver.token)).data?.length===0);
 check('owner cannot read invitation tokens as ordinary table columns',!(await api('/rest/v1/medical_caregiver_grants?select=invitation_token','GET',undefined,owner.token)).ok);
 check('other customer cannot read private grant rows',(await api('/rest/v1/medical_caregiver_grants?select=id','GET',undefined,other.token)).data?.length===0);
 check('owner sees safe invitation record',(await api('/rest/v1/medical_caregiver_grants?select=id,document_id','GET',undefined,owner.token)).data?.some(g=>g.document_id===doc.id));
 check('anonymous cannot accept invitation',!(await accept({token:anon},token)).ok);
 check('issuing owner cannot accept as caregiver',!(await accept(owner,token)).ok);
 check('caregiver cannot accept without explicit confirmation',!(await accept(caregiver,token,false)).ok);
 check('unknown token cannot provide access',!(await accept(other,randomUUID())).ok);
 const accepted=await accept(caregiver,token);
 check('authenticated caregiver explicitly accepts token',accepted.ok&&/^[0-9a-f-]{36}$/i.test(accepted.data));
 const grantId=accepted.data;
 check('invitation is single use',!(await accept(other,token)).ok);
 check('owner invitation token becomes unusable',!(await accept(owner,token)).ok);
 const shared=await inbox(caregiver);
 check('caregiver inbox exposes only safe selected document metadata',shared.ok&&shared.data.length===1&&shared.data[0].grant_id===grantId&&shared.data[0].document_label==='Synthetic caregiver attachment'&&!('storage_path' in shared.data[0])&&!('owner_user_id' in shared.data[0]));
 check('caregiver can read only specifically accepted attachment',(await download(caregiver)).bytes.equals(bytes));
 check('another same-animal document is not automatically shared',!(await download(caregiver,unshared.path)).ok);
 check('unrelated customer has no file access',!(await download(other)).ok);
 check('public bucket URL is not available',!(await storage('object/public/vfh-medical-private/'+doc.path,'GET',anon)).ok);
 check('caregiver cannot enumerate owner document metadata',(await api('/rest/v1/animal_medical_documents?select=id','GET',undefined,caregiver.token)).data?.length===0);
 check('caregiver cannot create owner Storage object',!(await storage('object/vfh-medical-private/'+owner.id+'/'+animalId+'/'+randomUUID()+'.pdf','POST',caregiver.token,bytes)).ok);
 await storage('object/vfh-medical-private','DELETE',caregiver.token,JSON.stringify({prefixes:[doc.path]}),'application/json');
 check('caregiver cannot delete shared owner file',((await download(owner)).bytes.equals(bytes)));
 const mediated=await rpc('medical_request_caregiver_attachment',{p_grant:grantId},caregiver.token);
 check('caregiver mediated request returns exact scoped path',mediated.ok&&mediated.data===doc.path);
 const audit=await api('/rest/v1/medical_caregiver_access_audit?select=action&grant_id=eq.'+grantId,'GET',undefined,owner.token);
 check('owner audits consent acceptance and mediated request',audit.ok&&['invited','accepted','access_requested'].every(a=>audit.data.some(x=>x.action===a)));
 check('outsider cannot enumerate caregiver audit',(await api('/rest/v1/medical_caregiver_access_audit?select=id','GET',undefined,other.token)).data?.length===0);
 check('unrelated user cannot revoke caregiver access',!(await rpc('medical_revoke_caregiver',{p_grant:grantId},other.token)).ok);
 // A service-issued capability models a legacy bearer URL; no user token is
 // sent when redeeming it. Never log the capability or use hosted Storage.
 const signEndpoint=base+'/storage/v1/object/sign/vfh-medical-private/'+doc.path;
 const mint=token=>fetch(signEndpoint,{method:'POST',headers:{apikey:anon,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({expiresIn:20})});
 check('authorized caregiver cannot mint a new bearer URL',!(await mint(caregiver.token)).ok);
 check('cleared document owner cannot mint a new bearer URL',!(await mint(owner.token)).ok);
 const legacy=await mint(service);
 assert.ok(legacy.ok,'Disposable service-issued legacy capability fixture');
 const signedPath=(await legacy.json()).signedURL;
 assert.ok(typeof signedPath==='string'&&signedPath.startsWith('/object/sign/'),'Expected relative Storage capability');
 const signedUrl=base+'/storage/v1'+signedPath;
 const redeem=()=>fetch(signedUrl,{cache:'no-store',redirect:'error'});
 const beforeRevocation=await redeem();
 check('legacy bearer retrieves exact synthetic bytes before revocation',beforeRevocation.ok&&Buffer.from(await beforeRevocation.arrayBuffer()).equals(bytes));
 const rev=await rpc('medical_revoke_caregiver',{p_grant:grantId},owner.token);
 check('owner revokes specific attachment permission',rev.ok&&rev.data===true);
 check('revoked caregiver cannot directly download original bytes',!(await download(caregiver)).ok);
 check('revoked caregiver cannot mint a bearer URL',!(await mint(caregiver.token)).ok);
 const afterRevocation=await redeem();
 check('legacy bearer remains usable after caregiver revocation (known limitation)',afterRevocation.ok&&Buffer.from(await afterRevocation.arrayBuffer()).equals(bytes));
 await new Promise(resolve=>setTimeout(resolve,22000));
 check('legacy bearer expires independently of caregiver revocation',!(await redeem()).ok);
 check('revoked caregiver inbox clears',(await inbox(caregiver)).data?.length===0);
 check('revoked caregiver cannot request mediated path',!(await rpc('medical_request_caregiver_attachment',{p_grant:grantId},caregiver.token)).ok);
 const token2=(await issue(owner)).data;
 const grant2=(await accept(caregiver,token2)).data;
 check('new owner invitation permits a separate fresh authorization',(await download(caregiver)).ok);
 check('caregiver voluntarily relinquishes access',(await rpc('medical_revoke_caregiver',{p_grant:grant2},caregiver.token)).ok);
 check('self-revocation prevents future bytes',!(await download(caregiver)).ok);
 const token3=(await issue(owner)).data,grant3=(await accept(caregiver,token3)).data;
 const expired=await api('/rest/v1/medical_caregiver_grants?id=eq.'+grant3,'PATCH',{created_at:new Date(Date.now()-3*3600000).toISOString(),expires_at:new Date(Date.now()-3600000).toISOString()},service);
 assert.ok(expired.ok,'Synthetic service-role clock advance');
 check('expired caregiver permission loses future Storage access',!(await download(caregiver)).ok);
 check('expired permission disappears from caregiver inbox',(await inbox(caregiver)).data?.length===0);
 const token4=(await issue(owner)).data,grant4=(await accept(caregiver,token4)).data;
 const move=await api('/rest/v1/customer_animals?id=eq.'+animalId,'PATCH',{user_id:foreignOwner.id},service);
 assert.ok(move.ok,'Synthetic owner reassignment fixture');
 check('animal owner change immediately blocks caregiver download',!(await download(caregiver)).ok);
 check('owner change denies mediated lookup',!(await rpc('medical_request_caregiver_attachment',{p_grant:grant4},caregiver.token)).ok);
 check('owner change removes caregiver inbox records',(await inbox(caregiver)).data?.length===0);
 console.log('FEATURE13 CAREGIVER ATTACHMENT AUTH TOTAL '+count+' PASSED; local synthetic documents and identities only');
})().catch(err=>{console.error('FAIL caregiver attachments '+String(err.stack||err).replace(/[0-9a-f]{48,}/ig,'[REDACTED]'));process.exitCode=1});
