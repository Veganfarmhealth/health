/* Feature 13 Stage 1A: private medical documents for owned animals only.
 * No signed URLs, public uploads, automatic clinic sharing or clinical interpretation.
 */
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {verifyMedicalFile} from './medical-file-validation.mjs';
const db=createClient('https://fkktmbffvwyhgcbppwtv.supabase.co','sb_publishable_26iFCMK3wBuxR1kguUBNdw_lrIx9Ed4');
const bucket='vfh-medical-private', e=id=>document.getElementById(id);
let uid=null,ownerAnimals=new Map(),sessionEpoch=0,documentRequest=0;
function current(epoch,owner,request){return epoch===sessionEpoch&&uid===owner&&(request===undefined||request===documentRequest)}
function clearPrivate(){++sessionEpoch;++documentRequest;uid=null;ownerAnimals.clear();e('medicalRecords').hidden=true;e('medicalList').replaceChildren();e('medicalAnimal').replaceChildren();e('medicalUpload').reset();e('medicalStatus').textContent='Sign in to manage private documents.';}
function say(text){e('medicalStatus').textContent=text}
async function authCheck(){
 const {data,error}=await db.auth.getUser();
 if(error||!data?.user||data.user.id!==uid)throw Error('Session expired. Sign in again.');
 return data.user;
}
function docElement(tag,text){const node=document.createElement(tag);node.textContent=text;return node;}
async function loadAnimals(){
 const epoch=sessionEpoch,owner=uid;
 await authCheck();
 if(!current(epoch,owner))return;
 const {data,error}=await db.from('customer_animals')
  .select('id,name,species').eq('user_id',uid).order('created_at',{ascending:false}).limit(100);
 if(!current(epoch,owner))return;
 await authCheck();
 if(!current(epoch,owner))return;
 if(error)throw Error('Unable to load animals for private records.');
 ownerAnimals=new Map((data||[]).map(a=>[a.id,a]));
 const previous=e('medicalAnimal').value;
 e('medicalAnimal').replaceChildren();
 for(const a of data||[]){const option=document.createElement('option');option.value=a.id;option.textContent=a.name+' · '+a.species;e('medicalAnimal').append(option);}
 if(ownerAnimals.has(previous))e('medicalAnimal').value=previous;
 e('medicalUploadButton').disabled=!ownerAnimals.size;
 e('medicalRefresh').disabled=!ownerAnimals.size;
 if(!ownerAnimals.size){e('medicalList').replaceChildren(docElement('p','Add your animal under My animals before storing veterinary documents.'));return;}
 await listDocuments();
}
async function listDocuments(){
 const epoch=sessionEpoch,owner=uid,request=++documentRequest;
 const animal=e('medicalAnimal').value;
 e('medicalList').replaceChildren();if(!ownerAnimals.has(animal))return;
 try{
  await authCheck();say('Loading your private documents…');
  const {data,error}=await db.from('animal_medical_documents')
   .select('id,storage_path,display_name,document_kind,content_type,created_at,file_size_bytes,screening_status')
   .eq('user_id',uid).eq('animal_id',animal).order('created_at',{ascending:false}).limit(100);
  if(!current(epoch,owner,request))return;
  await authCheck();
  if(!current(epoch,owner,request))return;
  if(error)throw Error('Private documents unavailable.');
  if(!data?.length)e('medicalList').append(docElement('p','No private documents for this animal.'));
  for(const file of data||[]){
   const card=docElement('article','');card.className='appointment-row';
   card.append(docElement('h4',file.display_name));
   card.append(docElement('p',file.document_kind+' · '+new Date(file.created_at).toLocaleDateString('en-IN')+' · '+Math.ceil(file.file_size_bytes/1024)+' KB'));
   const cleared=file.screening_status==='cleared';
   card.append(docElement('p',cleared?'Scanner clearance recorded — private download available.':'Safety review '+(file.screening_status||'pending')+' — downloads and sharing are disabled.'));
   const download=docElement('button','Download privately');download.type='button';download.disabled=!cleared;
   download.onclick=async()=>{
    download.disabled=true;
    try{
     await authCheck();
     if(!confirm('Download a private document? File-format checks do not prove files are malware-free. Open only documents from trusted sources.'))return;
     // Log an owner-only authorization request before attempting private Storage
     // download. This is NOT an audit of all direct Storage API egress.
     const {data:permit,error:permissionError}=await db.rpc('authorize_owner_medical_download',{p_document_id:file.id});
     if(!current(epoch,owner,request))return;
     await authCheck();
     if(!current(epoch,owner,request))return;
     if(permissionError||!permit?.storage_path)throw Error('Private download authorization denied or safety review incomplete.');
     const {data:blob,error:failure}=await db.storage.from(bucket).download(permit.storage_path);
     if(!current(epoch,owner,request))return;
     await authCheck();
     if(!current(epoch,owner,request))return;
     if(failure||!blob)throw Error('Private download denied or file missing.');
     const url=URL.createObjectURL(blob),link=document.createElement('a');
     link.href=url;link.download=file.display_name.replace(/[^a-z0-9._ -]/gi,'_').slice(0,80)+(file.content_type==='application/pdf'?'.pdf':file.content_type==='image/png'?'.png':'.jpg');
     document.body.append(link);link.click();link.remove();
     setTimeout(()=>URL.revokeObjectURL(url),30000);say('Private download prepared.');
    }catch(err){say(err.message);}finally{download.disabled=false;}
   };
   const remove=docElement('button','Delete document');remove.type='button';
   remove.onclick=async()=>{
    if(!confirm('Permanently delete this private document?'))return;
    remove.disabled=true;
    try{
     await authCheck();
     if(!current(epoch,owner,request))return;
     const storage=await db.storage.from(bucket).remove([file.storage_path]);
     if(!current(epoch,owner,request))return;
     await authCheck();
     if(!current(epoch,owner,request))return;
     if(storage.error)throw Error('Unable to delete private file. Record was retained.');
     const meta=await db.from('animal_medical_documents').delete().eq('id',file.id).eq('user_id',owner);
     if(!current(epoch,owner,request))return;
     await authCheck();
     if(!current(epoch,owner,request))return;
     if(meta.error)throw Error('File removed but metadata cleanup failed. Refresh and contact support.');
     say('Private document deleted.');await listDocuments();
    }catch(err){if(current(epoch,owner,request)){say(err.message);remove.disabled=false;}}
    finally{if(current(epoch,owner,request))remove.disabled=false;}
   };
   // Explicit per-document, per-verified-clinic sharing. No public URLs or automatic sharing.
   const shareWrap=document.createElement('section');shareWrap.className='medical-sharing';
   const shareHeading=docElement('h5','Time-limited clinic sharing');shareWrap.append(shareHeading);
   const hint=docElement('p','Only an authorized veterinarian at the selected verified clinic may access this document. Sharing does not transfer ownership.');
   shareWrap.append(hint);
   const selectLabel=docElement('label','Verified clinic');
   const select=document.createElement('select');select.setAttribute('aria-label','Verified clinic for '+file.display_name);
   const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Select a verified clinic';select.append(placeholder);
   selectLabel.append(select);
   const expiryLabel=docElement('label','Consent duration');
   const duration=document.createElement('select');duration.setAttribute('aria-label','Sharing duration for '+file.display_name);
   for(const hours of [1,2,6,24,48]){const option=document.createElement('option');option.value=String(hours);option.textContent=hours+' hour'+(hours===1?'':'s');duration.append(option);}
   expiryLabel.append(duration);shareWrap.append(selectLabel,expiryLabel);
   const shareButton=docElement('button','Authorize selected clinic');
   shareButton.type='button';shareButton.disabled=!cleared;
   const shareStatus=docElement('p','');shareStatus.setAttribute('role','status');shareStatus.setAttribute('aria-live','polite');
   const currentGrants=document.createElement('div');currentGrants.setAttribute('aria-label','Existing sharing authorizations');
   let clinicsLoaded=false;
   const loadVerifiedClinics=async()=>{
    if(clinicsLoaded)return;await authCheck();
    if(!current(epoch,owner,request))return;
    const {data,error}=await db.from('clinics').select('id,name,city').eq('published',true).eq('active',true).eq('verification_status','approved').order('name').limit(100);
    if(!current(epoch,owner,request))return;
    await authCheck();
    if(!current(epoch,owner,request))return;
    if(error)throw Error('Unable to verify clinic directory.');select.replaceChildren(placeholder);
    for(const clinic of data||[]){const option=document.createElement('option');option.value=clinic.id;option.textContent=clinic.name+' · '+clinic.city;select.append(option);}
    clinicsLoaded=true;
   };
   const loadGrants=async()=>{
    await authCheck();
    if(!current(epoch,owner,request))return;
    const {data,error}=await db.from('medical_document_grants').select('id,clinic_id,expires_at,revoked_at').eq('document_id',file.id).order('granted_at',{ascending:false});
    if(!current(epoch,owner,request))return;
    await authCheck();
    if(!current(epoch,owner,request))return;
    if(error)throw Error('Could not verify active sharing permissions.');
    currentGrants.replaceChildren();
    for(const grant of data||[]){
     const active=!grant.revoked_at&&Date.parse(grant.expires_at)>Date.now();
     const line=document.createElement('p');
     line.append(docElement('span',active?'Active until '+new Date(grant.expires_at).toLocaleString('en-IN'):'Expired or revoked'));
     if(active){
      const reference=docElement('code',grant.id);
      line.append(docElement('span',' · Clinic grant reference: '),reference);
      const revoke=docElement('button','Revoke future access');revoke.type='button';
      revoke.onclick=async()=>{
       revoke.disabled=true;
       try{await authCheck();const {data,error}=await db.rpc('revoke_medical_document_grant',{p_grant_id:grant.id});
        if(error||data!==true)throw Error('Unable to revoke grant.');shareStatus.textContent='Future access revoked. Previously downloaded copies cannot be recalled.';await loadGrants();
       }catch(err){shareStatus.textContent=err.message;revoke.disabled=false;}
      };
      line.append(revoke);
     }
     currentGrants.append(line);
    }
   };
   select.onfocus=()=>loadVerifiedClinics().catch(err=>{shareStatus.textContent=err.message;});
   shareButton.onclick=async()=>{
    shareButton.disabled=true;
    try{
     await authCheck();await loadVerifiedClinics();
     if(!cleared)throw Error('Scanner clearance required before sharing.');
     if(!select.value)throw Error('Select a verified clinic to authorize.');
     if(!confirm('Share only this document with authorized veterinarians at the selected clinic for '+duration.value+' hours?'))return;
     const {data,error}=await db.rpc('grant_medical_document',{p_document_id:file.id,p_clinic_id:select.value,p_hours:Number(duration.value)});
     if(error||!data)throw Error('Sharing was rejected. Confirm animal ownership and clinic verification.');
     shareStatus.textContent='Selected clinic authorized until expiry. Sharing reference: '+data+' . Share this reference only with your chosen veterinarian.';
     await loadGrants();
    }catch(err){shareStatus.textContent=err.message;}
    finally{shareButton.disabled=false;}
   };
   shareWrap.append(shareButton,shareStatus,currentGrants);
   if(!current(epoch,owner,request))return;
   card.append(download,remove,shareWrap);e('medicalList').append(card);
   await loadGrants();
   if(!current(epoch,owner,request))return;
  }
  say('Private records loaded. Only your signed-in account can access these documents.');
 }catch(err){if(current(epoch,owner,request)){
   e('medicalList').replaceChildren();
   say(err.message);
  }}
}
e('medicalAnimal').onchange=listDocuments;
e('medicalRefresh').onclick=()=>loadAnimals().catch(err=>say(err.message));
e('medicalUpload').onsubmit=async event=>{
 event.preventDefault();
 const submit=e('medicalUploadButton');submit.disabled=true;
 const selected=e('medicalFile').files[0],animal=e('medicalAnimal').value;
 const epoch=sessionEpoch,owner=uid,title=e('medicalTitle').value.trim(),kind=e('medicalKind').value;
 try{
  await authCheck();
  if(!ownerAnimals.has(animal))throw Error('Select an animal you own.');
  // Verify actual file header/trailer (and image decoder) before any Storage request.
  // A matching signature does not establish malware safety or clinical authenticity.
  const inspected=await verifyMedicalFile(selected);
  if(!current(epoch,owner))return;
  if(!title||title.length>120)throw Error('Enter a short document title.');
  await authCheck();
  if(!current(epoch,owner))return;
  const path=owner+'/'+animal+'/'+crypto.randomUUID()+'.'+inspected.extension;
  say('Uploading securely into your private animal folder…');
  const uploaded=await db.storage.from(bucket).upload(path,selected,{contentType:inspected.mime,upsert:false,cacheControl:'0'});
  if(uploaded.error)throw Error('Private upload rejected. Check file format and your permissions.');
  if(!current(epoch,owner))return;
  const metadata=await db.from('animal_medical_documents').insert({
   user_id:owner,animal_id:animal,storage_path:path,document_kind:kind,
   display_name:title,content_type:inspected.mime,file_size_bytes:inspected.size
  });
  if(!current(epoch,owner))return;
  if(metadata.error){
   await db.storage.from(bucket).remove([path]);
   throw Error('Document metadata was rejected. Private upload was rolled back where possible.');
  }
  e('medicalUpload').reset();e('medicalAnimal').value=animal;
  await listDocuments();if(current(epoch,owner))say('Document uploaded into private quarantine. Downloads and sharing remain disabled until genuine scanner clearance.');
 }catch(err){if(current(epoch,owner))say(err.message);}finally{if(current(epoch,owner))submit.disabled=!ownerAnimals.size;}
};
async function init(){
 const epoch=sessionEpoch;
 try{
  const {data,error}=await db.auth.getUser();
  if(epoch!==sessionEpoch||error||!data?.user)return;
  uid=data.user.id;e('medicalRecords').hidden=false;await loadAnimals();
 }catch(err){if(epoch===sessionEpoch)say(err.message);}
}
db.auth.onAuthStateChange((event,session)=>{
 if(event==='SIGNED_OUT'||!session?.user){clearPrivate();return;}
 if(uid&&session.user.id!==uid){clearPrivate();void init();}
});
window.addEventListener('pagehide',clearPrivate);
window.addEventListener('pageshow',event=>{if(event.persisted)void init();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearPrivate();else void init();});
init();
