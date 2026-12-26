/* A-06 private recovery photo RLS and Storage: real disposable GoTrue sessions. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Isolated Supabase keys required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted environment refused');
const bucket='vfh-recovery-photos-private';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMB/DXemwAAAABJRU5ErkJggg==','base64');
let passed=0;function pass(label,ok){assert.ok(ok,label);passed++;console.log('PASS private recovery photograph '+label)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,
 Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},
 ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}return{ok:r.ok,status:r.status,data};
}
const rpc=(fn,args,token)=>api('/rest/v1/rpc/'+fn,'POST',args,token);
async function user(label){
 const email='qa-recovery-photo-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const s=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok&&s.data.access_token);
 return{id:a.data.id,token:s.data.access_token};
}
const photoUrl=path=>'/storage/v1/object/'+bucket+'/'+path;
async function storage(path,method,token,bytes){
 const r=await fetch(base+photoUrl(path),{method,headers:{apikey:anon,Authorization:'Bearer '+token,
 ...(bytes?{'Content-Type':'image/png','x-upsert':'false'}:{})},...(bytes?{body:bytes}:{})});
 return{ok:r.ok,status:r.status};
}
(async()=>{
 const [owner,vet,foreign,caregiver]=await Promise.all(['owner','vet','foreign','caregiver'].map(user));
 const animal=await api('/rest/v1/customer_animals?select=id','POST',{name:'Synthetic recovery photo animal',species:'Dog'},owner.token);
 assert.ok(animal.ok&&animal.data.length===1);const animalId=animal.data[0].id;
 const path=owner.id+'/'+animalId+'/'+randomUUID()+'.png';
 const foreignPath=foreign.id+'/'+animalId+'/'+randomUUID()+'.png';
 pass('anonymous image upload denied',!(await storage(path,'POST',anon,png)).ok);
 pass('unrelated user cannot upload to owner folder',!(await storage(path,'POST',foreign.token,png)).ok);
 pass('unrelated user cannot create plausible cross-owner photo path',!(await storage(foreignPath,'POST',foreign.token,png)).ok);
 const upload=await storage(path,'POST',owner.token,png);
 pass('owner uploads genuine PNG bytes to private Storage',upload.ok);
 const args={p_animal:animalId,p_path:path,p_mime:'image/png',p_size:png.length,p_stage:'before',p_note:'Synthetic observed before condition',p_update:null};
 pass('anonymous cannot attach uploaded photo',!(await rpc('record_animal_recovery_photo',args,anon)).ok);
 pass('unrelated user cannot attach another owner photo',!(await rpc('record_animal_recovery_photo',args,foreign.token)).ok);
 pass('fake reported file size denied',!(await rpc('record_animal_recovery_photo',{...args,p_size:png.length+1},owner.token)).ok);
 pass('fake MIME denied',!(await rpc('record_animal_recovery_photo',{...args,p_mime:'image/jpeg'},owner.token)).ok);
 pass('invalid stage denied',!(await rpc('record_animal_recovery_photo',{...args,p_stage:'clinical_diagnosis'},owner.token)).ok);
 pass('nonexistent Recovery update reference denied',!(await rpc('record_animal_recovery_photo',{...args,p_update:randomUUID()},owner.token)).ok);
 const created=await rpc('record_animal_recovery_photo',args,owner.token);
 pass('owner records attributable private before photo',created.ok&&/^[a-f0-9-]{36}$/.test(created.data));
 pass('same Storage object cannot be registered twice',!(await rpc('record_animal_recovery_photo',args,owner.token)).ok);
 const meta=await api('/rest/v1/animal_recovery_photos?select=id,stage,storage_path,owner_user_id&animal_id=eq.'+animalId,'GET',undefined,owner.token);
 pass('owner reads actual private photo metadata',meta.ok&&meta.data.length===1&&meta.data[0].stage==='before'&&meta.data[0].owner_user_id===owner.id);
 const direct=await api('/rest/v1/animal_recovery_photos','POST',args,owner.token);
 pass('direct metadata forgery disallowed',!direct.ok);
 const otherRows=await api('/rest/v1/animal_recovery_photos?select=id','GET',undefined,foreign.token);
 pass('unrelated user cannot enumerate recovery photos',otherRows.ok&&otherRows.data.length===0);
 pass('unrelated user cannot retrieve recovery photo bytes',
  !(await fetch(base+'/storage/v1/object/authenticated/'+bucket+'/'+path,{headers:{apikey:anon,Authorization:'Bearer '+foreign.token}})).ok);
 const ownerBytes=await fetch(base+'/storage/v1/object/authenticated/'+bucket+'/'+path,{headers:{apikey:anon,Authorization:'Bearer '+owner.token}});
 pass('owner downloads private photo using JWT not signed/public URL',ownerBytes.ok&&Buffer.from(await ownerBytes.arrayBuffer()).equals(png));
 const invite=await rpc('invite_animal_caregiver',{p_animal:animalId,p_hours:24,p_confirm:true},owner.token);assert.ok(invite.ok);
 const accepted=await rpc('accept_animal_caregiver_invitation',{p_token:invite.data,p_confirm:true},caregiver.token);assert.ok(accepted.ok);
 const carerRows=await api('/rest/v1/animal_recovery_photos?select=id','GET',undefined,caregiver.token);
 pass('caregiver observation consent does not grant private photo metadata',carerRows.ok&&carerRows.data.length===0);
 pass('caregiver cannot read private recovery Storage bytes',!(await fetch(base+'/storage/v1/object/authenticated/'+bucket+'/'+path,{headers:{apikey:anon,Authorization:'Bearer '+caregiver.token}})).ok);
 const now=new Date().toISOString();
 const clinic=await api('/rest/v1/clinics?select=id','POST',{
 name:'QA Recovery Photo Clinic',doctor_details:'Synthetic verified doctor',address:'Synthetic Street',
 city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',
 latitude:19.08,longitude:72.88,consultation_fee_paise:0,services:['consultation'],species:['Dog'],
 doctor_name:'Synthetic',registration_number:'QA',registration_authority:'QA',
 identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,
 verification_status:'approved',active:true,published:true},service);
 assert.ok(clinic.ok&&clinic.data.length===1);const cid=clinic.data[0].id;
 assert.ok((await api('/rest/v1/vetnow_staff','POST',{clinic_id:cid,user_id:vet.id,professional_role:'veterinarian'},service)).ok);
 const before=await api('/rest/v1/animal_recovery_photos?select=id','GET',undefined,vet.token);
 pass('verified veterinarian cannot read before animal-owner consent',before.ok&&before.data.length===0);
 const consent=await rpc('authorize_animal_clinical_care',{p_animal:animalId,p_clinic:cid,p_hours:24},owner.token);assert.ok(consent.ok);
 const vetRows=await api('/rest/v1/animal_recovery_photos?select=id,stage','GET',undefined,vet.token);
 pass('assigned veterinarian reads private recovery photo after explicit consent',vetRows.ok&&vetRows.data.length===1&&vetRows.data[0].stage==='before');
 const vetBytes=await fetch(base+'/storage/v1/object/authenticated/'+bucket+'/'+path,{headers:{apikey:anon,Authorization:'Bearer '+vet.token}});
 pass('verified consented veterinarian can download private bytes',vetBytes.ok&&Buffer.from(await vetBytes.arrayBuffer()).equals(png));
 const revoked=await rpc('revoke_animal_clinical_care',{p_consent:consent.data},owner.token);assert.ok(revoked.ok);
 const after=await api('/rest/v1/animal_recovery_photos?select=id','GET',undefined,vet.token);
 pass('existing veterinarian JWT loses photo metadata on consent revocation',after.ok&&after.data.length===0);
 pass('existing veterinarian JWT loses private Storage access after revocation',
  !(await fetch(base+'/storage/v1/object/authenticated/'+bucket+'/'+path,{headers:{apikey:anon,Authorization:'Bearer '+vet.token}})).ok);
 const audit=await api('/rest/v1/animal_recovery_photo_audit?select=event_kind,actor_id','GET',undefined,owner.token);
 pass('owner has immutable creation audit event',audit.ok&&audit.data.length===1&&audit.data[0].event_kind==='created'&&audit.data[0].actor_id===owner.id);
 pass('unrelated account cannot see photo audit',
  (await api('/rest/v1/animal_recovery_photo_audit?select=id','GET',undefined,foreign.token)).data.length===0);
 pass('cannot unlink metadata while Storage bytes still exist',
  !(await rpc('unlink_animal_recovery_photo',{p_photo:created.data,p_expected_path:path},owner.token)).ok);
 const removed=await fetch(base+'/storage/v1/object/'+bucket,{method:'DELETE',
  headers:{apikey:anon,Authorization:'Bearer '+owner.token,'Content-Type':'application/json'},
  body:JSON.stringify({prefixes:[path]})});
 assert.ok(removed.ok,'Owner-only official Storage API removal required');
 const unlink=await rpc('unlink_animal_recovery_photo',{p_photo:created.data,p_expected_path:path},owner.token);
 pass('owner unlink works only after private Storage deletion',unlink.ok&&unlink.data===true);
 const history=await api('/rest/v1/animal_recovery_photo_audit?select=event_kind','GET',undefined,owner.token);
 pass('immutable audit retains create and delete events',history.ok&&history.data.length===2&&history.data.some(x=>x.event_kind==='removed'));
 console.log('A-06 PRIVATE RECOVERY PHOTO STORAGE AND RLS '+passed+' PASSED');
})().catch(e=>{console.error('FAIL private recovery photo '+String(e.stack||e).replace(/[A-Za-z0-9_-]{48,}/g,'[REDACTED]'));process.exitCode=1});
