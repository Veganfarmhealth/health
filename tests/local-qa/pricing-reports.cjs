/* Feature 08: authenticated discrepancy reporting against a genuinely published synthetic price.
 * Disposable local Supabase only. Never contacts a hosted project.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const base='http://127.0.0.1:54321',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable Supabase credentials required');
if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted database forbidden');
let passed=0;function pass(name,value){assert.ok(value,name);passed++;console.log('PASS pricing reports '+name)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;try{data=await r.json()}catch{}return{ok:r.ok,status:r.status,data,headers:{
  contentType:r.headers.get('content-type'),contentRange:r.headers.get('content-range'),
  preferenceApplied:r.headers.get('preference-applied')
 }};
}
async function user(label){const email='qa-price-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const made=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(made.ok);
 const signed=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(signed.ok);
 return{id:made.data.id,token:signed.data.access_token,email,password};}
(async()=>{
 const [admin,staff,reception,customer,other]=await Promise.all(['admin','staff','reception','customer','other'].map(user));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const now=new Date().toISOString();
 const clinic=await api('/rest/v1/clinics?select=*','POST',{
  name:'Synthetic Pricing QA Clinic',doctor_details:'Synthetic price publication fixture',
  address:'123 QA Pricing Road',city:'Mumbai',state:'Maharashtra',pin_code:'400001',
  phone:'0000000000',latitude:19.076,longitude:72.878,consultation_fee_paise:0,
  services:['consultation'],species:['Dog'],doctor_name:'Synthetic QA Vet',
  registration_number:'QA-PRICE-'+randomUUID().slice(0,8),registration_authority:'QA Synthetic Authority',
  qualifications:'Synthetic QA qualification',identity_checked_at:now,registration_checked_at:now,
  qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true
 },service);
 assert.ok(clinic.ok&&clinic.data?.length===1,'synthetic verified clinic fixture');
 const clinicId=clinic.data[0].id;
 const staffLink=await api('/rest/v1/vetnow_staff','POST',[
  {clinic_id:clinicId,user_id:staff.id,professional_role:'clinic_administrator'},
  {clinic_id:clinicId,user_id:reception.id,professional_role:'receptionist'}
 ],service);
 assert.ok(staffLink.ok,'authorized synthetic clinic team roles');
 const created=await api('/rest/v1/pricing_entries?select=id','POST',{
  clinic_id:clinicId,service_code:'qa_consultation',service_name:'QA consultation',
  species:['Dog'],price_type:'fixed',price_min_paise:25000,price_max_paise:null,
  rescuer_min_paise:null,rescuer_max_paise:null,inclusions:'Synthetic consultation fixture',
  exclusions:'None',concession_terms:'None',is_active:true
 },staff.token);
 if(!created.ok)throw Error('clinic administrator price create failed: HTTP '+created.status+' '+JSON.stringify(created.data).slice(0,500));
 assert.ok(created.data?.length===1,'authorized clinic administrator creates price');
 const priceId=created.data[0].id;
 const passwordOnlyAdmin=admin.token;
 const denyApprovalAal1=await api('/rest/v1/rpc/admin_review_pricing_entry','POST',{p_entry_id:priceId,p_approve:true},passwordOnlyAdmin);
 pass('password-only administrator cannot approve prices',!denyApprovalAal1.ok&&denyApprovalAal1.data?.code==='42501');
 const privateReadAal1=await api('/rest/v1/pricing_private_reviews?select=entry_id&entry_id=eq.'+priceId,'GET',undefined,passwordOnlyAdmin);
 pass('AAL1 administrator denied private pricing evidence query',privateReadAal1.ok&&privateReadAal1.data.length===0);
 await upgradeToAal2(admin,anon);
 const draft=await api('/rest/v1/pricing_entries?select=id,reviewed_at,is_active&id=eq.'+priceId,'GET',undefined,staff.token);
 pass('new clinic price is active but unpublished by default',draft.ok&&draft.data.length===1&&draft.data[0].reviewed_at===null&&draft.data[0].is_active===true);
 const staffEdit=await api('/rest/v1/pricing_entries?select=id,service_name&id=eq.'+priceId,'PATCH',{service_name:'QA consultation updated'},staff.token);
 if(!staffEdit.ok)console.error('CLINIC ADMIN DRAFT EDIT FAILURE',JSON.stringify({status:staffEdit.status,data:staffEdit.data,headers:staffEdit.headers}));
 pass('clinic administrator can modify its own draft price',staffEdit.ok&&staffEdit.data?.[0]?.service_name==='QA consultation updated');
 const receptionEdit=await api('/rest/v1/pricing_entries?select=id,service_name&id=eq.'+priceId,'PATCH',{service_name:'Receptionist unauthorized edit'},reception.token);
 const afterReceptionEdit=await api('/rest/v1/pricing_entries?select=id,service_name&id=eq.'+priceId,'GET',undefined,staff.token);
 pass('receptionist cannot modify clinic pricing',receptionEdit.ok&&receptionEdit.data?.length===0&&afterReceptionEdit.data?.[0]?.service_name==='QA consultation updated');
 const outsiderEdit=await api('/rest/v1/pricing_entries?select=id,service_name&id=eq.'+priceId,'PATCH',{service_name:'Outsider unauthorized edit'},other.token);
 const afterOutsiderEdit=await api('/rest/v1/pricing_entries?select=id,service_name&id=eq.'+priceId,'GET',undefined,staff.token);
 pass('unassigned user cannot modify clinic pricing',outsiderEdit.ok&&outsiderEdit.data?.length===0&&afterOutsiderEdit.data?.[0]?.service_name==='QA consultation updated');
 const receptionistCreate=await api('/rest/v1/pricing_entries?select=id','POST',{
  clinic_id:clinicId,service_code:'qa_reception_price',service_name:'Receptionist must not price',
  species:['Dog'],price_type:'fixed',price_min_paise:10000,price_max_paise:null,
  rescuer_min_paise:null,rescuer_max_paise:null,inclusions:'Synthetic',exclusions:'None',concession_terms:'None',is_active:true
 },reception.token);
 pass('receptionist cannot create or manage pricing',!receptionistCreate.ok);
 const outsiderCreate=await api('/rest/v1/pricing_entries?select=id','POST',{
  clinic_id:clinicId,service_code:'qa_outsider_price',service_name:'Unassigned user must not price',
  species:['Dog'],price_type:'fixed',price_min_paise:10000,price_max_paise:null,
  rescuer_min_paise:null,rescuer_max_paise:null,inclusions:'Synthetic',exclusions:'None',concession_terms:'None',is_active:true
 },other.token);
 pass('unassigned user cannot create clinic pricing',!outsiderCreate.ok);
 const hidden=await api('/rest/v1/public_treatment_pricing?select=id&id=eq.'+priceId,'GET',undefined,anon);
 pass('unreviewed treatment price is not public',hidden.ok&&hidden.data.length===0);
 const adminRecognized=await api('/rest/v1/rpc/check_health_admin','POST',{},admin.token);
 console.log('PRICING ADMIN IDENTITY DIAGNOSTIC',JSON.stringify({
  status:adminRecognized.status,headers:adminRecognized.headers,body:adminRecognized.data
 }));
 pass('synthetic platform administrator is recognized by database authorization',
  adminRecognized.ok&&adminRecognized.data===true);
 const unauthorizedReview=await api('/rest/v1/rpc/admin_review_pricing_entry','POST',{p_entry_id:priceId,p_approve:true},customer.token);
 pass('ordinary customer cannot approve treatment prices',!unauthorizedReview.ok);
 const receptionistReview=await api('/rest/v1/rpc/admin_review_pricing_entry','POST',{p_entry_id:priceId,p_approve:true},reception.token);
 pass('receptionist cannot publish treatment prices',!receptionistReview.ok);
 const staffReview=await api('/rest/v1/rpc/admin_review_pricing_entry','POST',{p_entry_id:priceId,p_approve:true},staff.token);
 pass('clinic administrator cannot self-approve pricing',!staffReview.ok);
 const directReview=await api('/rest/v1/pricing_entries?id=eq.'+priceId,'PATCH',{reviewed_at:now},admin.token);
 pass('administrator cannot bypass narrow review action through direct table update',!directReview.ok);
 const approved=await api('/rest/v1/rpc/admin_review_pricing_entry','POST',{p_entry_id:priceId,p_approve:true},admin.token);
 if(!approved.ok){
  console.error('PRICING REVIEW FAILURE',JSON.stringify({
   status:approved.status,headers:approved.headers,body:approved.data,
   postgresCode:approved.data?.code??null,message:approved.data?.message??null,
   details:approved.data?.details??null,hint:approved.data?.hint??null
  }));
 }
 assert.ok(approved.ok,'administrator reviews price');
 const visible=await api('/rest/v1/public_treatment_pricing?select=id,clinic_id,price_type,price_min_paise&id=eq.'+priceId,'GET',undefined,anon);
 pass('only reviewed price becomes public',visible.ok&&visible.data.length===1&&visible.data[0].price_min_paise===25000);
 const reportBody={pricing_id:priceId,clinic_id:clinicId,details:'Synthetic discrepancy: displayed amount differs from the written clinic estimate.'};
 pass('anonymous cannot submit a price discrepancy',!(await api('/rest/v1/pricing_reports','POST',reportBody,anon)).ok);
 const report=await api('/rest/v1/pricing_reports?select=id,reporter,status','POST',reportBody,customer.token);
 assert.ok(report.ok&&report.data?.length===1,'customer submits discrepancy for an actually published price');
 const reportId=report.data[0].id;
 pass('customer can read own discrepancy',((await api('/rest/v1/pricing_reports?select=id&id=eq.'+reportId,'GET',undefined,customer.token)).data||[]).length===1);
 pass('another customer cannot read private discrepancy',((await api('/rest/v1/pricing_reports?select=id&id=eq.'+reportId,'GET',undefined,other.token)).data||[]).length===0);
 pass('clinic staff cannot read reporter identity or private discrepancy',((await api('/rest/v1/pricing_reports?select=id&id=eq.'+reportId,'GET',undefined,staff.token)).data||[]).length===0);
 pass('customer cannot resolve or rewrite discrepancy',!(await api('/rest/v1/pricing_reports?id=eq.'+reportId,'PATCH',{status:'resolved'},customer.token)).ok);
 pass('unrelated customer cannot alter discrepancy',!(await api('/rest/v1/pricing_reports?id=eq.'+reportId,'PATCH',{status:'resolved'},other.token)).ok);
 const directModeration=await api('/rest/v1/pricing_reports?id=eq.'+reportId,'PATCH',{status:'reviewed'},admin.token);
 pass('report status cannot be changed through direct Data API update',!directModeration.ok);
 const unverifiedModeration=await api('/rest/v1/rpc/admin_moderate_pricing_report','POST',{p_report_id:reportId,p_status:'reviewed'},passwordOnlyAdmin);
 pass('previous AAL1 administrator token cannot moderate reports',!unverifiedModeration.ok&&unverifiedModeration.data?.code==='42501');
 const resolved=await api('/rest/v1/rpc/admin_moderate_pricing_report','POST',{p_report_id:reportId,p_status:'reviewed'},admin.token);
 pass('administrator can moderate discrepancy',resolved.ok);
 const final=await api('/rest/v1/pricing_reports?select=status&id=eq.'+reportId,'GET',undefined,customer.token);
 pass('reporter sees moderated status without admin-only data',final.ok&&final.data?.[0]?.status==='reviewed'&&!('reviewed_by' in final.data[0]));
 const audit=await api('/rest/v1/pricing_audit?select=action,before_record,after_record&action=eq.REPORT_STATUS_UPDATE','GET',undefined,admin.token);
 pass('administrator can inspect discrepancy moderation audit history',
  audit.ok&&audit.data.some(x=>x.after_record?.report_id===reportId&&x.after_record?.status==='reviewed'));
 const reject=await api('/rest/v1/rpc/admin_review_pricing_entry','POST',{p_entry_id:priceId,p_approve:false},admin.token);
 pass('platform administrator can reject an active price',reject.ok);
 const rejectedPublic=await api('/rest/v1/public_treatment_pricing?select=id&id=eq.'+priceId,'GET',undefined,anon);
 pass('rejected price remains hidden from public directory',rejectedPublic.ok&&rejectedPublic.data.length===0);
 const reapprove=await api('/rest/v1/rpc/admin_review_pricing_entry','POST',{p_entry_id:priceId,p_approve:true},admin.token);
 pass('platform administrator can reapprove a corrected active price',reapprove.ok);
 const privateEvidence=await api('/rest/v1/pricing_private_reviews?select=entry_id','POST',{
  entry_id:priceId,private_notes:'Synthetic QA evidence record',evidence_path:'qa/pricing/synthetic-proof.pdf'
 },admin.token);
 pass('administrator can attach private pricing evidence',privateEvidence.ok);
 const unverifiedEvidence=await api('/rest/v1/pricing_private_reviews?select=entry_id&entry_id=eq.'+priceId,'GET',undefined,passwordOnlyAdmin);
 pass('old AAL1 token cannot read persisted private pricing evidence',unverifiedEvidence.ok&&unverifiedEvidence.data?.length===0);
 const evidenceInvalidated=await api('/rest/v1/pricing_entries?select=id,reviewed_at&id=eq.'+priceId,'GET',undefined,admin.token);
 pass('adding private evidence invalidates prior publication approval',
  evidenceInvalidated.ok&&evidenceInvalidated.data[0]?.reviewed_at===null);
 const evidenceHidden=await api('/rest/v1/public_treatment_pricing?select=id&id=eq.'+priceId,'GET',undefined,anon);
 pass('price is removed from public directory after evidence changes',evidenceHidden.ok&&evidenceHidden.data.length===0);
 const priceAudit=await api('/rest/v1/pricing_audit?select=action,entry_id,before_record,after_record&entry_id=eq.'+priceId,'GET',undefined,admin.token);
 pass('approval, rejection and evidence invalidation preserve price audit history',
  priceAudit.ok&&priceAudit.data.filter(x=>x.action==='UPDATE').length>=3);
 const unverifiedAudit=await api('/rest/v1/pricing_audit?select=action&entry_id=eq.'+priceId,'GET',undefined,passwordOnlyAdmin);
 pass('old AAL1 token cannot browse populated private pricing audit',unverifiedAudit.ok&&unverifiedAudit.data.length===0);
 console.log('FEATURE08 PRICING DISCREPANCY '+passed+' PASSED; disposable local Supabase only');
})().catch(e=>{console.error('FAIL pricing reports '+String(e.stack||e));process.exitCode=1});
