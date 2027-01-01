/* Feature 11 Stage 1C: real disposable GoTrue/JWT/SQL RLS & receptionist walk-in browser. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local keys required');
let count=0;const pass=(label,truth)=>{assert.ok(truth,label);count++;console.log('PASS walk-in '+label)};
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=null}return{ok:r.ok,status:r.status,data};
}
async function user(label){
 const email='vfh-walkin-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok);
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok&&s.data.access_token);
 return{id:u.data.id,session:s.data,token:s.data.access_token};
}
const rpc=(args,token)=>req('/rest/v1/rpc/register_reception_walkin','POST',args,token);
(async()=>{
 const [staff,foreign,guest]=await Promise.all(['reception','foreign','customer'].map(user));
 const now=new Date().toISOString();
 const clinic=x=>({name:x,doctor_details:'Synthetic local only',address:'Synthetic Road',city:'Mumbai',state:'Maharashtra',pin_code:'400001',phone:'0000000000',latitude:19.07,longitude:72.87,consultation_fee_paise:0,services:['consultation'],species:['Dog','Cat'],doctor_name:'Synthetic Vet',registration_number:'SYNTHETIC-NOT-REAL',registration_authority:'QA',identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,clinic_checked_at:now,verification_status:'approved',active:true,published:true});
 const c=await req('/rest/v1/clinics?select=*','POST',[clinic('Synthetic Walkin Clinic A'),clinic('Synthetic Walkin Clinic B')],service);
 assert.ok(c.ok&&c.data.length===2);const [a,b]=c.data;
 const roles=await req('/rest/v1/vetnow_staff','POST',[
 {clinic_id:a.id,user_id:staff.id,professional_role:'receptionist'},
 {clinic_id:b.id,user_id:foreign.id,professional_role:'receptionist'}],service);assert.ok(roles.ok);
 const args={p_clinic_id:a.id,p_kind:'street_rescuer',p_species:'Dog',p_animal_label:'Unowned rescue dog',p_note:'Synthetic QA street animal',p_client_nonce:randomUUID()};
 pass('anon cannot register',!(await rpc(args,anon)).ok);
 pass('customer cannot register',!(await rpc(args,guest.token)).ok);
 pass('foreign clinic staff cannot register',!(await rpc(args,foreign.token)).ok);
 pass('foreign clinic scoping rejects forged clinic',!(await rpc({...args,p_clinic_id:b.id},staff.token)).ok);
 pass('invalid intake rejected',!(await rpc({...args,p_kind:'owned_by_staff'},staff.token)).ok);
 const first=await rpc(args,staff.token);
 pass('authorized rescuer walk-in accepted',first.ok&&/^[0-9a-f-]{36}$/.test(first.data));
 const again=await rpc(args,staff.token);
 pass('idempotent same staff and payload returns same record',again.ok&&again.data===first.data);
 pass('forged nonce reuse with different animal rejected',!(await rpc({...args,p_animal_label:'Different case'},staff.token)).ok);
 pass('other staff may not reuse nonce',!(await rpc(args,foreign.token)).ok);
 const pet=await rpc({...args,p_kind:'pet_owner',p_animal_label:'Pet cat',p_species:'Cat',p_client_nonce:randomUUID()},staff.token);
 pass('pet owner category supported',pet.ok&&pet.data!==first.data);
 const mine=await req('/rest/v1/reception_walkins?select=id,kind,registered_by&clinic_id=eq.'+a.id,'GET',undefined,staff.token);
 pass('assigned staff see exactly two walk-ins',mine.ok&&mine.data.length===2&&mine.data.some(x=>x.kind==='street_rescuer')&&mine.data.some(x=>x.kind==='pet_owner'));
 const other=await req('/rest/v1/reception_walkins?select=id&clinic_id=eq.'+a.id,'GET',undefined,foreign.token);
 pass('foreign staff cannot read another clinic',other.ok&&other.data.length===0);
 const customer=await req('/rest/v1/reception_walkins?select=id','GET',undefined,guest.token);
 pass('customer cannot read walk-in data',customer.ok&&customer.data.length===0);
 const write=await req('/rest/v1/reception_walkins','POST',{clinic_id:a.id,registered_by:guest.id,kind:'street_rescuer',animal_species:'Dog',animal_label:'Forged',client_nonce:randomUUID()},guest.token);
 pass('direct client write denied',!write.ok);
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  await grantLoopbackAccess(context,app);
  await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==app||!url.pathname.endsWith('.html'))return route.continue();
   const res=await route.fetch(),html=(await res.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
   return route.fulfill({response:res,body:html,contentType:'text/html'});
  });
  const page=await context.newPage();
  await page.goto(app+'/professional-reception.html',{waitUntil:'domcontentloaded'});
  await page.evaluate(async({base,anon,session})=>{
   const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');const client=createClient(base,anon);
   const x=await client.auth.setSession(session);if(x.error||!x.data.session)throw Error('Local auth session did not persist');
  },{base,anon,session:{access_token:staff.token,refresh_token:staff.session.refresh_token}});
  await page.goto(app+'/professional-reception.html?clinic='+a.id,{waitUntil:'domcontentloaded'});
  await page.locator('#panel').waitFor({state:'visible',timeout:30000});
  pass('authenticated receptionist sees walk-in controls',await page.locator('#walkinForm').isVisible());
  await page.locator('#walkinKind').selectOption('street_rescuer');
  await page.locator('#walkinSpecies').selectOption('Dog');
  await page.locator('#walkinAnimal').fill('Mobile rescued animal');
  await page.locator('#walkinSubmit').click();
  await page.getByText(/Walk-in recorded\. Reference:/).waitFor({timeout:30000});
  pass('mobile browser submits real authorized walk-in RPC',true);
  pass('mobile layout no horizontal overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  const revoked=await req('/rest/v1/vetnow_staff?clinic_id=eq.'+a.id+'&user_id=eq.'+staff.id,'DELETE',undefined,service);assert.ok(revoked.ok);
  pass('revoked staff denied immediately at RPC',!(await rpc({...args,p_client_nonce:randomUUID()},staff.token)).ok);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByText(/No clinic reception permissions assigned/).waitFor({timeout:30000});
  pass('reloaded mobile reception hides controls after revocation',!(await page.locator('#panel').isVisible()));
  await context.close();
 }finally{await browser.close()}
 console.log('FEATURE11 WALKIN LOCAL AUTH TOTAL '+count+' PASSED; synthetic data only');
})().catch(e=>{console.error('FAIL walk-in '+String(e.message||e).replace(/[a-f0-9]{48}/g,'[REDACTED]'));process.exitCode=1});
