/* Phase 13 Feature 17: genuine local Supabase administrator browser, protected editing, private audits and axe. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {chromium}=require('playwright'),AxeBuilder=require('@axe-core/playwright').default;
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);let passed=0;
function check(label,result){assert.ok(result,label);passed++;console.log('PASS protected provider browser '+label)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status};
}
const rpc=(name,args,token)=>api('/rest/v1/rpc/'+name,'POST',args,token);
async function user(label){
 const email='qa-provider-admin-ui-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const c=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(c.ok);
 const s=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok);
 return{id:c.data.id,email,password,session:s.data,token:s.data.access_token};
}
async function pageFor(browser,who,viewport){
 const context=await browser.newContext({viewport,reducedMotion:'reduce'});
 await grantLoopbackAccess(context,app);
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',r=>r.abort());
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==app||!(u.pathname.endsWith('.html')||u.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch();
  const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();
 await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async ({base,anon,email,password,id})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const client=createClient(base,anon);
  const login=await client.auth.signInWithPassword({email,password});
  if(login.error||!login.data.session)throw Error('Genuine local browser sign-in failed: '+(login.error?.code||login.error?.name||'no-session'));
  const identity=await client.auth.getUser();
  if(identity.error||identity.data.user?.id!==id)throw Error('Local browser identity verification failed');
 },{base,anon,email:who.email,password:who.password,id:who.id});
 await page.goto(app+'/admin-healthcare-network.html',{waitUntil:'domcontentloaded'});
 return{context,page};
}
(async()=>{
 const [admin,customer,vet]=await Promise.all(['admin','customer','veterinarian'].map(user));
 assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const provider={p_category:'veterinary_hospital',p_name:'Synthetic Admin Browser Provider',p_address:'123 Synthetic QA Lane Mumbai',p_city:'Mumbai',p_state:'Maharashtra',p_pin:'400001',p_phone:null,p_website:null,p_description:'Synthetic local only',p_species:['Dog'],p_capabilities:['consultation']};
 const created=await rpc('network_create_provider',provider,admin.token);assert.ok(created.ok,JSON.stringify(created));
 assert.ok((await rpc('network_review_provider',{p_id:created.data,p_approve:true,p_note:'Synthetic independent local identity check'},admin.token)).ok);
 const browser=await chromium.launch();
 try{
  const adminUI=await pageFor(browser,admin,{width:390,height:844});
  try{
   const page=adminUI.page;
   // Other integrated suites intentionally seed additional providers in the same
   // disposable database; select this exact fixture by its real server UUID.
   const reviewRow=page.locator('#items article[data-provider-id="'+created.data+'"]');
   await page.locator('#panel').waitFor({state:'visible',timeout:30000});
   await reviewRow.waitFor({state:'visible',timeout:30000});
   check('real admin session loads protected review workspace',await reviewRow.count()===1);
   check('provider name visible to authorized admin',(await reviewRow.innerText()).includes(provider.p_name));
   check('private reviewer notes available only inside admin workspace',(await reviewRow.locator('textarea').inputValue()).includes('Synthetic independent local identity'));
   check('mobile layout fits 390px',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   await reviewRow.getByRole('button',{name:'Edit profile'}).click();
   check('existing profile fields prefilled in edit form',(await page.locator('#name').inputValue())===provider.p_name);
   await page.locator('#name').fill('Synthetic Rechecked Provider');
   check('save action prominently states re-verification',(await page.locator('#createSubmit').innerText()).includes('re-verification'));
   page.once('dialog',dialog=>dialog.accept());
   await page.locator('#createSubmit').click();
   await page.getByText('Profile updated and submitted for fresh independent verification.',{exact:false}).waitFor({timeout:30000});
   const hidden=await api('/rest/v1/healthcare_network_providers?select=id&id=eq.'+created.data,'GET',undefined,anon);
   check('real admin edit immediately removes public directory profile',hidden.ok&&hidden.data.length===0);
   await reviewRow.getByText('Synthetic Rechecked Provider',{exact:false}).first().waitFor({timeout:30000});
   check('admin UI displays new profile awaiting independent approval',(await reviewRow.innerText()).includes('Synthetic Rechecked Provider')&&(await reviewRow.innerText()).includes('Not approved'));
   await reviewRow.locator('textarea').fill('Synthetic second independently reviewed identity and affiliation');
   page.once('dialog',dialog=>dialog.accept());
   await reviewRow.getByRole('button',{name:'Approve after independent verification'}).click();
   await page.getByText('Review decision recorded.').waitFor({timeout:30000});
   const reverified=await api('/rest/v1/healthcare_network_providers?select=id,name&id=eq.'+created.data,'GET',undefined,anon);
   check('fresh independent reapproval restores updated public listing',reverified.ok&&reverified.data[0].name==='Synthetic Rechecked Provider');
   // Wait for the reloaded, approved row before opening its asynchronous history.
   // The status message appears before load() completes and is not a render barrier.
   await reviewRow.getByRole('button',{name:'Revoke approval'}).waitFor({state:'visible',timeout:30000});
   await reviewRow.getByRole('button',{name:'Verification history'}).click();
   await reviewRow.getByText('profile updated',{exact:false}).first().waitFor({timeout:30000});
   check('real admin browser can inspect historical verification events',(await reviewRow.innerText()).includes('review approved')&&(await reviewRow.innerText()).includes('profile updated'));
   const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   console.log('PROVIDER ADMIN AXE '+JSON.stringify(axe.violations.map(v=>({id:v.id,impact:v.impact}))));
   check('provider editing has no serious or critical accessibility violations',!axe.violations.some(v=>v.impact==='serious'||v.impact==='critical'));
   await page.setViewportSize({width:1440,height:900});
   check('desktop admin workspace has no horizontal overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  }finally{await adminUI.context.close()}
  for(const [role,userAccount] of [['customer',customer],['veterinarian',vet]]){
   const denied=await pageFor(browser,userAccount,{width:390,height:844});
   try{
    await denied.page.getByText('Administrator approval required.',{exact:false}).waitFor({timeout:30000});
    check(role+' signed-in browser cannot open provider review workspace',await denied.page.locator('#panel').isHidden());
    check(role+' signed-in browser does not receive private verification notes',!(await denied.page.locator('body').innerText()).includes('Synthetic second independently'));
   }finally{await denied.context.close()}
  }
 }finally{await browser.close()}
 console.log('FEATURE17 PROVIDER EDIT AUTHENTICATED BROWSER TOTAL '+passed+' PASSED; local GoTrue and Chromium only');
})().catch(e=>{console.error('FAIL protected provider browser '+String(e.stack||e));process.exitCode=1});
