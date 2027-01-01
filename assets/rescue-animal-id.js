/* Ownerless rescue identity, privacy-safe user interface.
 * Uses authenticated RPCs; never creates ownership, appointment or medical sharing locally.
 */
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.121.0';
const db=createClient('https://fkktmbffvwyhgcbppwtv.supabase.co','sb_publishable_26iFCMK3wBuxR1kguUBNdw_lrIx9Ed4');
const e=id=>document.getElementById(id);
let uid=null,registrationNonce=null;
function notify(id,message){e(id).textContent=message}
function control(id,busy){e(id).disabled=busy}
async function liveUser(){
 const {data,error}=await db.auth.getUser();
 if(error||!data?.user||data.user.id!==uid)throw Error('Your session expired. Sign in again.');
 return data.user;
}
function cell(tag,value){const node=document.createElement(tag);node.textContent=value;return node;}
async function showOwnRecords(){
 const {data,error}=await db.from('rescue_animal_registry')
   .select('id,rescue_health_id,species,animal_label,registered_by,owner_user_id,registered_at')
   .order('registered_at',{ascending:false}).limit(100);
 if(error)throw Error('Unable to load your private rescue identities.');
 e('rescues').replaceChildren();e('transferRescueId').replaceChildren();
 if(!data?.length)e('rescues').append(cell('p','No ownerless rescue records are accessible to this account yet.'));
 for(const a of data||[]){
  const card=cell('section','');card.className='card';
  card.append(cell('h4',a.animal_label+' · '+a.species));
  card.append(cell('p','Private rescue ID: '+a.rescue_health_id));
  card.append(cell('p',a.owner_user_id===uid?'You are the verified owner.':
    a.owner_user_id?'Custody record only. Verified owner is another account.':
    'Ownerless. No ownership is claimed.'));
  e('rescues').append(card);
  if(a.owner_user_id===uid){const option=document.createElement('option');option.value=a.rescue_health_id;option.textContent=a.animal_label+' · '+a.rescue_health_id;e('transferRescueId').append(option);}
 }
 e('transferIssue').disabled=e('transferRescueId').options.length===0;
}
async function loadAdminReview(){
 const admin=await db.rpc('check_health_admin');
 if(admin.error||admin.data!==true){e('rescueAdmin').hidden=true;return;}
 e('rescueAdmin').hidden=false;
 const {data,error}=await db.from('rescue_animal_claims')
  .select('id,animal_id,claimant_id,requested_at').eq('status','pending')
  .order('requested_at',{ascending:true}).limit(50);
 if(error){e('rescuePending').textContent='Unable to retrieve independent reviews.';return;}
 e('rescuePending').replaceChildren();
 if(!data?.length)e('rescuePending').append(cell('p','No claims awaiting review.'));
 for(const claim of data||[]){
  const card=cell('article','');card.className='card';
  card.append(cell('p','Pending claim '+claim.id+' · Animal reference '+claim.animal_id));
  card.append(cell('p','Claimant account '+claim.claimant_id+' · Submitted '+new Date(claim.requested_at).toLocaleDateString('en-IN')));
  const label=document.createElement('label'),verify=document.createElement('input');
  verify.type='checkbox';label.append(verify,document.createTextNode(' I independently checked genuine ownership evidence offline.'));
  card.append(label);
  const approve=cell('button','Approve verified claim');approve.type='button';
  const reject=cell('button','Reject claim');reject.type='button';
  approve.onclick=()=>review(true);reject.onclick=()=>review(false);
  async function review(accepted){
   if(accepted&&!verify.checked){notify('rescueStatus','Verify independent evidence before approval.');return;}
   approve.disabled=true;reject.disabled=true;
   try{
    await liveUser();
    const {data,error}=await db.rpc('review_rescue_ownership_claim',{
     p_claim_id:claim.id,p_approve:accepted,p_evidence_verified:accepted&&verify.checked
    });
    if(error||data!==true)throw Error('Independent review was not accepted.');
    notify('rescueStatus',accepted?'Verified claim approved.':'Ownership claim rejected.');
    await Promise.all([showOwnRecords(),loadAdminReview()]);
   }catch(err){notify('rescueStatus',err.message);approve.disabled=false;reject.disabled=false;}
  }
  card.append(approve,reject);e('rescuePending').append(card);
 }
}
e('rescueRegister').addEventListener('input',()=>{registrationNonce=null});
e('rescueRegister').onsubmit=async ev=>{
 ev.preventDefault();control('rescueCreate',true);
 const nonce=registrationNonce||crypto.randomUUID();registrationNonce=nonce;
 notify('rescueStatus','Checking your session and registering the ownerless animal…');
 try{
  await liveUser();
  const {data,error}=await db.rpc('register_ownerless_rescue_animal',{
   p_species:e('rescueSpecies').value,p_label:e('rescueLabel').value.trim(),p_nonce:nonce
  });
  if(error||!data)throw Error('Unable to register the rescue animal. Check the intake and retry.');
  notify('rescueStatus','Ownerless rescue identity registered. No owner was assigned.');
  registrationNonce=null;e('rescueRegister').reset();await showOwnRecords();
 }catch(err){notify('rescueStatus',err.message+' A retry keeps the same registration reference.');}
 finally{control('rescueCreate',false);}
};
e('rescueClaim').onsubmit=async ev=>{
 ev.preventDefault();control('claimSubmit',true);
 try{
  await liveUser();
  const {data,error}=await db.rpc('request_rescue_ownership_claim',{
   p_rescue_health_id:e('claimRescueId').value.trim().toUpperCase(),
   p_confirm:e('claimConsent').checked
  });
  if(error||!data)throw Error('Claim was not accepted. Check the private ID or existing review status.');
  notify('claimStatus','Claim submitted for independent review. Ownership is not granted.');
  e('rescueClaim').reset();await loadAdminReview();
 }catch(err){notify('claimStatus',err.message);}
 finally{control('claimSubmit',false);}
};
e('rescueTransfer').onsubmit=async ev=>{
 ev.preventDefault();control('transferIssue',true);e('transferOutput').value='';
 try{
  await liveUser();
  const {data,error}=await db.rpc('initiate_rescue_ownership_transfer',{
   p_rescue_health_id:e('transferRescueId').value,p_confirm:e('transferConsent').checked
  });
  if(error||!/^vfh-rescue-transfer:v1:[a-f0-9]{48}$/.test(data||''))throw Error('Transfer invitation unavailable. Verify ownership.');
  e('transferOutput').value=data;
  notify('transferStatus','Invitation generated. Only a signed-in recipient accepting the secret can complete transfer.');
  e('transferConsent').checked=false;
 }catch(err){notify('transferStatus',err.message);}
 finally{control('transferIssue',false);}
};
e('rescueAccept').onsubmit=async ev=>{
 ev.preventDefault();control('transferAccept',true);
 try{
  await liveUser();
  const {data,error}=await db.rpc('accept_rescue_ownership_transfer',{
   p_token:e('transferInput').value.trim(),p_confirm:e('transferAcceptConsent').checked
  });
  if(error||data!==true)throw Error('Invitation expired, invalid, reused or ownership has changed.');
  e('rescueAccept').reset();e('transferOutput').value='';
  notify('transferStatus','Ownership transfer accepted by recipient and recorded privately.');
  await showOwnRecords();
 }catch(err){notify('transferStatus',err.message);}
 finally{control('transferAccept',false);}
};
async function init(){
 try{
  const {data,error}=await db.auth.getUser();
  if(error||!data?.user)throw Error('Sign in to manage private rescue identities.');
  uid=data.user.id;e('rescueWorkspace').hidden=false;
  await Promise.all([showOwnRecords(),loadAdminReview()]);
 }catch(err){notify('rescueStatus',err.message);}
}
db.auth.onAuthStateChange(event=>{
 if(event==='SIGNED_OUT'){
  uid=null;e('rescueWorkspace').hidden=true;
  e('rescues').replaceChildren();e('rescuePending').replaceChildren();
  e('transferOutput').value='';e('transferInput').value='';
 }
});
init();
