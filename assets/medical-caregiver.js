/* Feature 13: owner-controlled single-attachment caregiver invitations.
 * Only publishable key used. Never cache invitations or store direct file links.
 */
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
const db=createClient('https://fkktmbffvwyhgcbppwtv.supabase.co','sb_publishable_26iFCMK3wBuxR1kguUBNdw_lrIx9Ed4');
const e=id=>document.getElementById(id);
const n=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el};
const say=value=>e('status').textContent=value;
let userId=null,epoch=0,caregiverRequest=0,ownerRequest=0,ownerDocumentIds=new Set();
const uuid=value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value||'');
const time=t=>new Date(t).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});
function clearToken(){e('inviteOutput').value='';e('invitationPanel').hidden=true}
function hide(){++epoch;++caregiverRequest;++ownerRequest;userId=null;ownerDocumentIds.clear();e('workspace').hidden=true;e('ownerGrants').replaceChildren();e('caregiverGrants').replaceChildren();e('ownerDocument').replaceChildren();e('inviteToken').value='';clearToken()}
async function session(){const r=await db.auth.getUser();if(r.error||!r.data.user||r.data.user.id!==userId)throw Error('Your authenticated session has changed. Please sign in again.');return r.data.user}
function option(id,text){const opt=n('option',text);opt.value=id;return opt}
async function loadOwner(){
 const gen=epoch,sequence=++ownerRequest;await session();
 const [animals,docs,grants]=await Promise.all([
  db.from('customer_animals').select('id,name').eq('user_id',userId).limit(150),
  db.from('animal_medical_documents').select('id,animal_id,display_name,document_kind').eq('user_id',userId).order('created_at',{ascending:false}).limit(150),
  db.from('medical_caregiver_grants').select('id,document_id,caregiver_user_id,expires_at,accepted_at,revoked_at').eq('owner_user_id',userId).order('created_at',{ascending:false}).limit(150)
 ]);
 if(gen!==epoch||sequence!==ownerRequest)return;
 if(animals.error||docs.error||grants.error)throw Error('Private owner documents or permissions unavailable.');
 const byAnimal=new Map((animals.data||[]).map(a=>[a.id,a.name]));
 const byDocument=new Map((docs.data||[]).map(d=>[d.id,d]));
 ownerDocumentIds=new Set(byDocument.keys());
 const chooser=e('ownerDocument');const old=chooser.value;chooser.replaceChildren(option('','Choose an owned medical attachment'));
 for(const d of docs.data||[])chooser.append(option(d.id,(byAnimal.get(d.animal_id)||'Animal')+' · '+d.display_name+' · '+d.document_kind));
 if(ownerDocumentIds.has(old))chooser.value=old;
 e('ownerGrants').replaceChildren();
 for(const g of grants.data||[]){
  const d=byDocument.get(g.document_id),entry=n('article','');entry.className='record';
  const expired=Date.parse(g.expires_at)<=Date.now(),active=!g.revoked_at&&!expired;
  const state=g.revoked_at?'Revoked':expired?'Expired':g.accepted_at?'Accepted by caregiver':'Awaiting acceptance';
  entry.append(n('h4',(d?.display_name||'Attachment')+' · '+state));
  entry.append(n('p','Access ends: '+time(g.expires_at)));
  if(active){
   const revoke=n('button','Revoke this permission');revoke.type='button';revoke.className='danger';
   revoke.onclick=async()=>{
    if(!confirm('Revoke this invitation or caregiver permission immediately?'))return;
    revoke.disabled=true;const gen=epoch,viewer=userId;
    try{await session();if(gen!==epoch||viewer!==userId)return;const r=await db.rpc('medical_revoke_caregiver',{p_grant:g.id});if(gen!==epoch||viewer!==userId)return;if(r.error||r.data!==true)throw Error('Revocation rejected.');await Promise.all([loadOwner(),loadCaregiver()]);if(gen===epoch&&viewer===userId)say('Caregiver permission revoked; further private file reads are denied.')}
    catch(err){if(gen===epoch&&viewer===userId)say(err.message)}finally{revoke.disabled=false}
   };entry.append(revoke)
  }
  e('ownerGrants').append(entry);
 }
 if(!grants.data?.length)e('ownerGrants').append(n('p','No caregiver invitations have been created for your documents.'));
}
async function loadCaregiver(){
 const gen=epoch,sequence=++caregiverRequest;
 // Never retain a previous permission list while verifying the current session and grants.
 e('caregiverGrants').replaceChildren();
 await session();const r=await db.rpc('medical_caregiver_inbox');
 if(gen!==epoch||sequence!==caregiverRequest)return;if(r.error)throw Error('Private caregiver attachments unavailable.');
 e('caregiverGrants').replaceChildren();
 for(const g of r.data||[]){
  const entry=n('article','');entry.className='record';
  entry.append(n('h4',g.animal_label+' · '+g.document_label));
  entry.append(n('p',g.document_kind+' · Access ends '+time(g.expires_at)));
  const actions=n('div','');actions.className='actions';
  const get=n('button','Download authorized attachment');get.type='button';
  get.onclick=async()=>{
   get.disabled=true;
   const gen=epoch,viewer=userId;
   try{
    if(Date.parse(g.expires_at)<=Date.now())throw Error('Caregiver permission expired. Refresh to check access.');
    await session();
    if(gen!==epoch||viewer!==userId)throw Error('Your authenticated session has changed. Please sign in again.');
    const permit=await db.rpc('medical_request_caregiver_attachment',{p_grant:g.grant_id});
    if(gen!==epoch||viewer!==userId)throw Error('Your authenticated session has changed. Please sign in again.');
    if(permit.error||!permit.data)throw Error('Owner authorization is no longer active.');
    const file=await db.storage.from('vfh-medical-private').download(permit.data);
    // In-flight downloads cannot be allowed to surface after an account switch.
    if(gen!==epoch||viewer!==userId)throw Error('Your authenticated session has changed. Please sign in again.');
    if(file.error||!file.data)throw Error('The authorized attachment is no longer accessible.');
    if(file.data.size>5242880)throw Error('File is larger than the supported download limit.');
    // Data may have arrived after owner revocation, expiry or ownership transfer.
    // Revalidate authorization against the server after receiving the bytes,
    // before creating a browser-visible download. Server Storage RLS remains authoritative.
    await session();
    if(gen!==epoch||viewer!==userId||Date.parse(g.expires_at)<=Date.now())
      throw Error('Your caregiver permission or authenticated session is no longer active.');
    const stillAuthorized=await db.rpc('medical_request_caregiver_attachment',{p_grant:g.grant_id});
    if(gen!==epoch||viewer!==userId)throw Error('Your authenticated session has changed. Please sign in again.');
    if(stillAuthorized.error||stillAuthorized.data!==permit.data||Date.parse(g.expires_at)<=Date.now())
      throw Error('Owner authorization is no longer active.');
    const url=URL.createObjectURL(file.data),link=document.createElement('a');
    link.href=url;link.download=(g.document_label||'medical-attachment').replace(/[^\p{L}\p{N} _.-]/gu,'').slice(0,70)||'medical-attachment';
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    say('Authorized attachment downloaded to your device. Keep it confidential.')
   }catch(err){if(gen===epoch&&viewer===userId)say(err.message)}finally{get.disabled=false}
  };
  const leave=n('button','Stop my access');leave.type='button';leave.className='secondary';
  leave.onclick=async()=>{
   if(!confirm('Stop your access to this private attachment?'))return;
   leave.disabled=true;const gen=epoch,viewer=userId;
   try{await session();if(gen!==epoch||viewer!==userId)return;const r=await db.rpc('medical_revoke_caregiver',{p_grant:g.grant_id});if(gen!==epoch||viewer!==userId)return;if(r.error||r.data!==true)throw Error('Permission could not be revoked.');await Promise.all([loadOwner(),loadCaregiver()]);if(gen===epoch&&viewer===userId)say('You no longer have caregiver access to that attachment.')}
   catch(err){if(gen===epoch&&viewer===userId)say(err.message);leave.disabled=false}
  };
  actions.append(get,leave);entry.append(actions);e('caregiverGrants').append(entry)
 }
 if(!r.data?.length)e('caregiverGrants').append(n('p','No currently authorized caregiver attachments. Accept an invitation above.'));
}
async function refresh(){
 await session();await Promise.all([loadOwner(),loadCaregiver()]);
 say('Your private document invitations and caregiver permissions are up to date.');
}
e('issueForm').onsubmit=async ev=>{
 ev.preventDefault();const button=e('issueButton'),gen=epoch,owner=userId;button.disabled=true;clearToken();
 try{
  await session();if(gen!==epoch||owner!==userId)return;const id=e('ownerDocument').value;
  if(!uuid(id)||!ownerDocumentIds.has(id)||!e('issueConsent').checked)throw Error('Choose your own document and confirm explicit permission.');
  const r=await db.rpc('medical_invite_caregiver',{p_document:id,p_hours:Number(e('duration').value),p_confirm:true});
  if(gen!==epoch||owner!==userId)return;
  if(r.error||!uuid(r.data))throw Error('Unable to create private caregiver invitation.');
  e('inviteOutput').value=r.data;e('invitationPanel').hidden=false;
  e('issueConsent').checked=false;await loadOwner();
  if(gen===epoch&&owner===userId)say('Private, one-use invitation created. Share it only with the intended caregiver.')
 }catch(err){if(gen===epoch&&owner===userId)say(err.message)}finally{button.disabled=false}
};
e('acceptForm').onsubmit=async ev=>{
 ev.preventDefault();const button=e('acceptButton'),gen=epoch,viewer=userId;button.disabled=true;
 try{
  await session();if(gen!==epoch||viewer!==userId)return;const token=e('inviteToken').value.trim();
  if(!uuid(token)||!e('acceptConsent').checked)throw Error('Enter a valid private invitation and explicitly accept.');
  const r=await db.rpc('medical_accept_caregiver_invite',{p_token:token,p_confirm:true});
  if(gen!==epoch||viewer!==userId)return;
  if(r.error||!uuid(r.data))throw Error('Invitation is invalid, consumed, expired or not authorized.');
  e('acceptForm').reset();await Promise.all([loadOwner(),loadCaregiver()]);
  if(gen===epoch&&viewer===userId)say('Read-only caregiver access accepted for one owner-selected attachment.')
 }catch(err){if(gen===epoch&&viewer===userId)say(err.message)}finally{button.disabled=false}
};
e('copyInvite').onclick=async()=>{try{if(!uuid(e('inviteOutput').value))throw Error('Invitation is empty.');await navigator.clipboard.writeText(e('inviteOutput').value);say('Invitation token copied. Share privately.')}catch{e('inviteOutput').focus();e('inviteOutput').select();say('Copy the selected invitation token privately.')}};
e('clearInvite').onclick=()=>{clearToken();say('Invitation token hidden from this screen. Create a new one if necessary.')};
e('refreshOwner').onclick=()=>loadOwner().then(()=>say('Owner permissions refreshed.')).catch(err=>say(err.message));
e('refreshCaregiver').onclick=()=>loadCaregiver().then(()=>say('Caregiver attachments refreshed.')).catch(err=>say(err.message));
db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||(userId&&session?.user?.id!==userId))hide()});
window.addEventListener('pagehide',hide);
window.addEventListener('pageshow',event=>{if(event.persisted)void init()});
async function init(){
 const gen=epoch;
 try{const {data,error}=await db.auth.getUser();if(gen!==epoch)return;if(error||!data.user)throw Error('Sign in at My Account first.');userId=data.user.id;e('workspace').hidden=false;await refresh()}
 catch(err){if(gen===epoch){hide();say(err.message+' Your files are not shown while signed out.')}}
}
init();
