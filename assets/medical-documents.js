/* Feature 13 Stage 1A: private medical documents for owned animals only.
 * No signed URLs, public uploads, automatic clinic sharing or clinical interpretation.
 */
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
const db=createClient('https://fkktmbffvwyhgcbppwtv.supabase.co','sb_publishable_26iFCMK3wBuxR1kguUBNdw_lrIx9Ed4');
const bucket='vfh-medical-private', e=id=>document.getElementById(id);
let uid=null,ownerAnimals=new Map();
function say(text){e('medicalStatus').textContent=text}
async function authCheck(){
 const {data,error}=await db.auth.getUser();
 if(error||!data?.user||data.user.id!==uid)throw Error('Session expired. Sign in again.');
 return data.user;
}
function docElement(tag,text){const node=document.createElement(tag);node.textContent=text;return node;}
async function loadAnimals(){
 await authCheck();
 const {data,error}=await db.from('customer_animals')
  .select('id,name,species').eq('user_id',uid).order('created_at',{ascending:false}).limit(100);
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
 const animal=e('medicalAnimal').value;
 e('medicalList').replaceChildren();if(!ownerAnimals.has(animal))return;
 try{
  await authCheck();say('Loading your private documents…');
  const {data,error}=await db.from('animal_medical_documents')
   .select('id,storage_path,display_name,document_kind,content_type,created_at,file_size_bytes')
   .eq('user_id',uid).eq('animal_id',animal).order('created_at',{ascending:false}).limit(100);
  if(error)throw Error('Private documents unavailable.');
  if(!data?.length)e('medicalList').append(docElement('p','No private documents for this animal.'));
  for(const file of data||[]){
   const card=docElement('article','');card.className='appointment-row';
   card.append(docElement('h4',file.display_name));
   card.append(docElement('p',file.document_kind+' · '+new Date(file.created_at).toLocaleDateString('en-IN')+' · '+Math.ceil(file.file_size_bytes/1024)+' KB'));
   const download=docElement('button','Download privately');download.type='button';
   download.onclick=async()=>{
    download.disabled=true;
    try{
     await authCheck();
     const {data:blob,error:failure}=await db.storage.from(bucket).download(file.storage_path);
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
     const storage=await db.storage.from(bucket).remove([file.storage_path]);
     if(storage.error)throw Error('Unable to delete private file. Record was retained.');
     const meta=await db.from('animal_medical_documents').delete().eq('id',file.id).eq('user_id',uid);
     if(meta.error)throw Error('File removed but metadata cleanup failed. Refresh and contact support.');
     say('Private document deleted.');await listDocuments();
    }catch(err){say(err.message);remove.disabled=false;}
   };
   card.append(download,remove);e('medicalList').append(card);
  }
  say('Private records loaded. Only your signed-in account can access these documents.');
 }catch(err){say(err.message);}
}
e('medicalAnimal').onchange=listDocuments;
e('medicalRefresh').onclick=()=>loadAnimals().catch(err=>say(err.message));
e('medicalUpload').onsubmit=async event=>{
 event.preventDefault();
 const submit=e('medicalUploadButton');submit.disabled=true;
 const selected=e('medicalFile').files[0],animal=e('medicalAnimal').value;
 try{
  await authCheck();
  if(!ownerAnimals.has(animal))throw Error('Select an animal you own.');
  const types={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'};
  if(!selected||!types[selected.type]||selected.size<1||selected.size>5242880)throw Error('Only PDF, JPEG or PNG files up to 5 MB are allowed.');
  const title=e('medicalTitle').value.trim();
  if(!title||title.length>120)throw Error('Enter a short document title.');
  const path=uid+'/'+animal+'/'+crypto.randomUUID()+'.'+types[selected.type];
  say('Uploading securely into your private animal folder…');
  const uploaded=await db.storage.from(bucket).upload(path,selected,{contentType:selected.type,upsert:false,cacheControl:'0'});
  if(uploaded.error)throw Error('Private upload rejected. Check file format and your permissions.');
  const metadata=await db.from('animal_medical_documents').insert({
   user_id:uid,animal_id:animal,storage_path:path,document_kind:e('medicalKind').value,
   display_name:title,content_type:selected.type,file_size_bytes:selected.size
  });
  if(metadata.error){
   await db.storage.from(bucket).remove([path]);
   throw Error('Document metadata was rejected. Private upload was rolled back where possible.');
  }
  e('medicalUpload').reset();e('medicalAnimal').value=animal;
  await listDocuments();say('Private veterinary document uploaded.');
 }catch(err){say(err.message);}finally{submit.disabled=!ownerAnimals.size;}
};
async function init(){
 try{
  const {data,error}=await db.auth.getUser();
  if(error||!data?.user)return;
  uid=data.user.id;e('medicalRecords').hidden=false;await loadAnimals();
 }catch(err){say(err.message);}
}
db.auth.onAuthStateChange(event=>{
 if(event==='SIGNED_OUT'){
  uid=null;ownerAnimals.clear();e('medicalRecords').hidden=true;
  e('medicalList').replaceChildren();e('medicalUpload').reset();
 }
});
init();
