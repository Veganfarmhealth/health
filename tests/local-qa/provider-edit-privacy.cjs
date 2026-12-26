/* Phase 13: genuine disposable Supabase Auth, PostgREST, SQL grants and referral revocation.
 * No production credentials or real provider/patient data. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Local disposable Supabase credentials required');
let passed=0;function check(label,condition){assert.ok(condition,label);passed++;console.log('PASS provider edit and privacy '+label)}
async function api(path,method='GET',body,token=anon){
 const response=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await response.json()}catch{}return{ok:response.ok,status:response.status,data};
}
const rpc=(name,body,token)=>api('/rest/v1/rpc/'+name,'POST',body,token);
async function user(label){
 const email='qa-provider-privacy-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const created=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(created.ok,JSON.stringify(created));
 const login=await api('/auth/v1/token?grant_type=password','POST',{email,password});
 assert.ok(login.ok,JSON.stringify(login));return{id:created.data.id,token:login.data.access_token};
}
const clinic=name=>({name,doctor_details:'Synthetic',address:'123 Synthetic QA Lane',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.076,longitude:72.878,consultation_fee_paise:0,services:['consultation'],species:['Dog'],doctor_name:'QA',registration_number:'QA-SYNTHETIC',registration_authority:'QA',identity_checked_at:new Date().toISOString(),registration_checked_at:new Date().toISOString(),qualifications_checked_at:new Date().toISOString(),clinic_checked_at:new Date().toISOString(),verification_status:'approved',active:true,published:true});
(async()=>{
 const [admin,customer,vet,owner,other]=await Promise.all(['admin','customer','vet','owner','other'].map(user));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const fixtures=await api('/rest/v1/clinics?select=*','POST',[clinic('QA original clinic'),clinic('QA destination clinic')],service);
 assert.ok(fixtures.ok&&fixtures.data.length===2);const[source,dest]=fixtures.data;
 assert.ok((await api('/rest/v1/vetnow_staff','POST',{clinic_id:dest.id,user_id:vet.id,professional_role:'veterinarian'},service)).ok);
 const payload={p_category:'veterinary_hospital',p_name:'Synthetic Reviewed Network',p_address:'123 Synthetic QA Lane Mumbai',p_city:'Mumbai',p_state:'Maharashtra',p_pin:'400001',p_phone:'9876543210',p_website:'https://example.invalid/provider',p_description:'Disposable QA fixture',p_species:['Dog'],p_capabilities:['consultation']};
 const made=await rpc('network_create_provider',payload,admin.token);assert.ok(made.ok,JSON.stringify(made));const id=made.data;
 const review=await rpc('network_review_provider',{p_id:id,p_approve:true,p_note:'Synthetic independent reviewer evidence private only'},admin.token);
 check('administrator approved new synthetic provider',review.ok&&review.data===true);
 const visible=token=>api('/rest/v1/healthcare_network_providers?select=id,name,category,city&'+'id=eq.'+id,'GET',undefined,token);
 check('safe directory projection readable anonymously',(await visible(anon)).data.length===1);
 check('safe directory projection readable to customer',(await visible(customer.token)).data.length===1);
 for(const [role,token] of [['anonymous',anon],['customer',customer.token],['veterinarian',vet.token],['administrator',admin.token]]){
  check(role+' direct verification note access denied',!(await api('/rest/v1/healthcare_network_providers?select=id,verification_note&id=eq.'+id,'GET',undefined,token)).ok);
  check(role+' direct reviewer identifier access denied',!(await api('/rest/v1/healthcare_network_providers?select=reviewed_by&id=eq.'+id,'GET',undefined,token)).ok);
  check(role+' wildcard row disclosure denied',!(await api('/rest/v1/healthcare_network_providers?select=*&id=eq.'+id,'GET',undefined,token)).ok);
 }
 check('anonymous cannot access admin provider evidence RPC',!(await rpc('network_admin_provider_reviews',{},anon)).ok);
 check('customer cannot access admin provider evidence RPC',!(await rpc('network_admin_provider_reviews',{},customer.token)).ok);
 check('veterinarian cannot access admin provider evidence RPC',!(await rpc('network_admin_provider_reviews',{},vet.token)).ok);
 const adminRows=await rpc('network_admin_provider_reviews',{},admin.token);
 check('administrator can inspect review notes via checked RPC',adminRows.ok&&adminRows.data.some(p=>p.id===id&&p.verification_note.includes('Synthetic independent reviewer evidence')&&p.reviewed_by===admin.id));
 const link=await rpc('network_review_clinic_link',{p_provider:id,p_clinic:dest.id,p_approve:true,p_evidence:'Independent private clinic verification evidence synthetic'},admin.token);
 assert.ok(link.ok,JSON.stringify(link));
 check('customer sees only allowed affiliation columns',(await api('/rest/v1/healthcare_network_clinic_links?select=provider_id,clinic_id&provider_id=eq.'+id,'GET',undefined,customer.token)).data.length===1);
 for(const [role,token] of [['anonymous',anon],['customer',customer.token],['veterinarian',vet.token],['administrator',admin.token]]){
  check(role+' cannot select private link evidence directly',!(await api('/rest/v1/healthcare_network_clinic_links?select=provider_id,evidence_note&provider_id=eq.'+id,'GET',undefined,token)).ok);
  check(role+' cannot select private link reviewer directly',!(await api('/rest/v1/healthcare_network_clinic_links?select=verified_by&provider_id=eq.'+id,'GET',undefined,token)).ok);
 }
 check('customer cannot list private link evidence RPC',!(await rpc('network_admin_clinic_links',{},customer.token)).ok);
 const adminLinks=await rpc('network_admin_clinic_links',{},admin.token);
 check('administrator can inspect link evidence through checked RPC',adminLinks.ok&&adminLinks.data.some(l=>l.provider_id===id&&l.verified_by===admin.id&&l.evidence_note.includes('Independent private clinic')));
 const animal=await api('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic healthcare animal',species:'Dog'},owner.token);
 assert.ok(animal.ok,JSON.stringify(animal));const animalId=animal.data[0].id;
 assert.ok((await rpc('authorize_animal_clinical_care',{p_animal:animalId,p_clinic:source.id,p_hours:12},owner.token)).ok);
 const referralArgs={p_animal:animalId,p_source_clinic:source.id,p_destination_clinic:dest.id,p_provider:id,p_reason:'Synthetic pre-edit care referral',p_hours:12,p_confirm:true};
 const before=await rpc('network_request_referral',referralArgs,owner.token);assert.ok(before.ok,JSON.stringify(before));
 check('provider link allows consented owner referral before editing',typeof before.data==='string');
 const initialReferral=await api('/rest/v1/healthcare_network_referrals?select=id&'+'id=eq.'+before.data,'GET',undefined,vet.token);
 check('destination veterinarian initially sees authorized referral',initialReferral.ok&&initialReferral.data.length===1);
 check('customer cannot edit provider',!(await rpc('network_edit_provider',{p_id:id,...payload,p_name:'Forged Customer Provider'},customer.token)).ok);
 check('veterinarian cannot edit provider',!(await rpc('network_edit_provider',{p_id:id,...payload,p_name:'Forged Vet Provider'},vet.token)).ok);
 check('anonymous cannot edit provider',!(await rpc('network_edit_provider',{p_id:id,...payload,p_name:'Forged Anonymous Provider'},anon)).ok);
 check('direct PATCH remains denied',!(await api('/rest/v1/healthcare_network_providers?id=eq.'+id,'PATCH',{name:'Forged Name'},admin.token)).ok);
 const invalid=await rpc('network_edit_provider',{p_id:id,...payload,p_pin:'999'},admin.token);
 check('invalid material update rejected by server constraint',!invalid.ok);
 check('invalid edit leaves approved public listing intact',(await visible(anon)).data.length===1);
 const noOp=await rpc('network_edit_provider',{p_id:id,...payload},admin.token);
 check('same-value admin edit is a no-op',noOp.ok&&noOp.data===true);
 check('no-op does not trigger needless re-verification',(await visible(anon)).data.length===1);
 const edited=await rpc('network_edit_provider',{p_id:id,...payload,p_name:'Synthetic Changed Network'},admin.token);
 check('admin can update material profile fields',edited.ok&&edited.data===true);
 check('edited profile immediately disappears from public directory',(await visible(anon)).data.length===0);
 const privateRows=await rpc('network_admin_provider_reviews',{},admin.token);
 const row=privateRows.data.find(p=>p.id===id);
 check('material edit clears review and visibility',row&&row.name==='Synthetic Changed Network'&&!row.approved&&!row.published&&!row.active&&!row.verified_at&&!row.reviewed_by&&!row.verification_note);
 const affiliation=await rpc('network_admin_clinic_links',{},admin.token);
 check('profile edit immediately revokes prior clinic affiliation',affiliation.ok&&affiliation.data.some(l=>l.provider_id===id&&l.clinic_id===dest.id&&l.revoked_at));
 check('old referral revoked for destination clinician',(await api('/rest/v1/healthcare_network_referrals?select=id&id=eq.'+before.data,'GET',undefined,vet.token)).data.length===0);
 const ownerOld=await api('/rest/v1/healthcare_network_referrals?select=id,status,revoked_at&id=eq.'+before.data,'GET',undefined,owner.token);
 check('owner retains cancelled historical referral',ownerOld.ok&&ownerOld.data[0].status==='cancelled'&&ownerOld.data[0].revoked_at);
 check('owner cannot create new referral during unverified editing',!(await rpc('network_request_referral',referralArgs,owner.token)).ok);
 check('administrator cannot reactivate unreviewed edit',!(await rpc('network_set_provider_active',{p_id:id,p_active:true},admin.token)).ok);
 check('customer cannot access provider verification audit',!(await rpc('network_admin_provider_audit',{p_provider:id},customer.token)).ok);
 const audit=await rpc('network_admin_provider_audit',{p_provider:id},admin.token);
 check('private audit records previous review and material edit',audit.ok&&audit.data.some(a=>a.action==='review_approved')&&audit.data.some(a=>a.action==='profile_updated'));
 check('audit identifies the real administrator',audit.data.every(a=>a.actor_id===admin.id));
 const reapprove=await rpc('network_review_provider',{p_id:id,p_approve:true,p_note:'Synthetic second independent review after changed name'},admin.token);
 check('fresh verification approval works',reapprove.ok&&reapprove.data===true);
 check('reapproved provider visible with new name',(await visible(anon)).data[0].name==='Synthetic Changed Network');
 check('old affiliation stays revoked after reapproval',(await rpc('network_admin_clinic_links',{},admin.token)).data.find(l=>l.provider_id===id).revoked_at!==null);
 check('old revoked referral never reappears',(await api('/rest/v1/healthcare_network_referrals?select=id&id=eq.'+before.data,'GET',undefined,vet.token)).data.length===0);
 check('fresh referral cannot proceed without newly reviewed link',!(await rpc('network_request_referral',referralArgs,owner.token)).ok);
 check('admin may separately re-verify clinic affiliation',(await rpc('network_review_clinic_link',{p_provider:id,p_clinic:dest.id,p_approve:true,p_evidence:'Reverified affiliation for updated synthetic legal name'},admin.token)).ok);
 check('previously revoked referral cannot reappear after affiliation restored',(await api('/rest/v1/healthcare_network_referrals?select=id&id=eq.'+before.data,'GET',undefined,vet.token)).data.length===0);
 const fresh=await rpc('network_request_referral',referralArgs,owner.token);
 check('fresh explicitly consented referral works after new independent checks',fresh.ok&&typeof fresh.data==='string');
 console.log('FEATURE17 PROVIDER EDIT PRIVACY AUTH TOTAL '+passed+' PASSED; local GoTrue/PostgREST/RLS only');
})().catch(err=>{console.error('FAIL provider edit/privacy '+String(err.stack||err));process.exitCode=1});
