/* Private owner referral UI. No medical-file disclosure and no privileged client credentials. */
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.121.0';
const db=createClient('https://fkktmbffvwyhgcbppwtv.supabase.co','sb_publishable_26iFCMK3wBuxR1kguUBNdw_lrIx9Ed4');
const el=id=>document.getElementById(id);
const add=(tag,txt)=>{const n=document.createElement(tag);n.textContent=txt;return n};
let userId=null,ready=false,destinations=new Map(),generation=0;
const status=t=>{el('referralStatus').textContent=t};
function option(select,id,title){const item=add('option',title);item.value=id;select.append(item)}
async function owner(){const auth=await db.auth.getUser();if(auth.error||!auth.data.user||auth.data.user.id!==userId)throw Error('Sign-in session expired.');return userId}
function clear(){++generation;for(const id of ['refAnimal','refSource','refDestination'])el(id).replaceChildren();el('refReason').value='';el('refConsent').checked=false;el('referralWorkspace').hidden=true;el('referralList').replaceChildren();userId=null;ready=false;destinations.clear()}
async function setup(){
 const request=++generation;
 const auth=await db.auth.getUser();
 if(request!==generation)return;
 if(auth.error||!auth.data?.user){clear();return}
 userId=auth.data.user.id;el('referralWorkspace').hidden=false;ready=true;
 try{await refresh()}catch{status('Unable to load your private referral options. Please try again.')}
}
async function refresh(){
 const request=++generation,expected=userId;
 await owner();
 if(request!==generation||expected!==userId)return;
 status('Loading approved clinics and your private referral records…');
 const [animals,consents,links,clinics,providers,referrals]=await Promise.all([
 db.from('customer_animals').select('id,name,species').eq('user_id',userId).order('created_at',{ascending:false}).limit(100),
 db.from('animal_clinical_consents').select('animal_id,clinic_id,expires_at,revoked_at').eq('owner_id',userId).is('revoked_at',null).gt('expires_at',new Date().toISOString()).limit(200),
 db.from('healthcare_network_clinic_links').select('provider_id,clinic_id').is('revoked_at',null).limit(200),
 db.from('clinics').select('id,name,city').eq('verification_status','approved').eq('published',true).eq('active',true).limit(200),
 db.from('healthcare_network_providers').select('id,name,category').eq('approved',true).eq('published',true).eq('active',true).limit(200),
 db.from('healthcare_network_referrals').select('id,animal_id,source_clinic_id,destination_clinic_id,provider_id,reason,status,expires_at,revoked_at,created_at').eq('owner_id',userId).order('created_at',{ascending:false}).limit(100)
 ]);
 if(request!==generation||expected!==userId)return;
 await owner();
 if(request!==generation||expected!==userId)return;
 if([animals,consents,links,clinics,providers,referrals].some(r=>r.error))throw Error('Private referral information is currently unavailable.');
 const mapClinics=new Map((clinics.data||[]).map(c=>[c.id,c]));
 const mapProviders=new Map((providers.data||[]).map(p=>[p.id,p]));
 const mapAnimals=new Map((animals.data||[]).map(a=>[a.id,a]));
 const animalSelect=el('refAnimal'),sourceSelect=el('refSource'),destSelect=el('refDestination');
 for(const s of [animalSelect,sourceSelect,destSelect]){s.replaceChildren();option(s,'','Choose an option')}
 for(const a of animals.data||[])option(animalSelect,a.id,a.name+' · '+a.species);
 const sourceConsents=consents.data||[];
 function updateSource(){
  const selectedAnimal=animalSelect.value;sourceSelect.replaceChildren();option(sourceSelect,'','Select a consented source clinic');
  const eligible=new Set(sourceConsents.filter(c=>c.animal_id===selectedAnimal).map(c=>c.clinic_id));
  for(const id of eligible){const clinic=mapClinics.get(id);if(clinic)option(sourceSelect,id,clinic.name+' · '+clinic.city)}
 }
 animalSelect.onchange=updateSource;updateSource();
 destinations.clear();
 for(const link of links.data||[]){
  const p=mapProviders.get(link.provider_id),c=mapClinics.get(link.clinic_id);
  if(!p||!c||!['veterinary_hospital','veterinary_doctor','specialized_treatment','rehabilitation_centre'].includes(p.category))continue;
  const key=p.id+':'+c.id;destinations.set(key,{provider:p,clinic:c});option(destSelect,key,p.name+' → '+c.name+' · '+c.city);
 }
 el('referralList').replaceChildren();
 for(const r of referrals.data||[]){
  const item=add('article','');item.className='listing';
  const a=mapAnimals.get(r.animal_id),c=mapClinics.get(r.destination_clinic_id),p=mapProviders.get(r.provider_id);
  item.append(add('h4',(a?.name||'Animal')+' → '+(p?.name||'Provider')+' / '+(c?.name||'Clinic')));
  item.append(add('p','Status: '+r.status+' · Expires: '+new Date(r.expires_at).toLocaleString('en-IN')));
  item.append(add('p','Reason: '+r.reason));
  if(!r.revoked_at&&r.status!=='cancelled'){
   const revoke=add('button','Revoke referral');revoke.type='button';
   revoke.onclick=async()=>{if(!confirm('Revoke this referral and immediately stop clinician access?'))return;revoke.disabled=true;
    try{await owner();const result=await db.rpc('network_revoke_referral',{p_referral:r.id});if(result.error||result.data!==true)throw Error('Revocation was rejected.');await refresh();status('Referral revoked. Clinical access to this referral is disabled.')}
    catch(err){status(err.message);revoke.disabled=false}};
   item.append(revoke);
  }
  el('referralList').append(item);
 }
 if(!referrals.data?.length)el('referralList').append(add('p','No referral requests yet.'));
 status('Private referral options ready. Medical records remain separately protected.');
}
el('referralForm').onsubmit=async ev=>{
 ev.preventDefault();const button=el('refSubmit');button.disabled=true;
 try{
  await owner();const target=destinations.get(el('refDestination').value);
  if(!target)throw Error('Choose a currently linked, approved clinic.');
  const reason=el('refReason').value.trim(),animal=el('refAnimal').value,source=el('refSource').value;
  if(!animal||!source||source===target.clinic.id||reason.length<8||reason.length>600||!el('refConsent').checked)throw Error('Select different approved clinics and give explicit patient consent.');
  const r=await db.rpc('network_request_referral',{p_animal:animal,p_source_clinic:source,p_destination_clinic:target.clinic.id,p_provider:target.provider.id,p_reason:reason,p_hours:Number(el('refDuration').value),p_confirm:true});
  if(r.error||!r.data)throw Error('Referral not created. Check current care consent and provider affiliation.');
  el('refReason').value='';el('refConsent').checked=false;await refresh();
  status('Referral requested. The destination veterinarian must separately accept. No medical documents were sent.');
 }catch(err){status(err.message)}finally{button.disabled=false}
};
el('refRefresh').onclick=()=>refresh().catch(err=>status(err.message));
db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||!session){clear();return}if(session.user.id!==userId){clear();void setup()}else if(!ready)void setup()});
window.addEventListener('pagehide',clear);
window.addEventListener('pageshow',event=>{if(event.persisted)void setup()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')clear();else void setup()});
void setup();
