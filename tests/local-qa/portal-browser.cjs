/* Real browser authentication against local Supabase Auth. Only app config is rewritten to 127.0.0.1; no API mocks. */
const {chromium,webkit}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const auth='http://127.0.0.1:54321',app='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Local keys are required');
async function req(path,method='GET',body,privileged=false){
 const key=privileged?service:anon;
 const r=await fetch(auth+path,{method,headers:{apikey:key,Authorization:'Bearer '+key,Accept:'application/json',Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const text=await r.text();let data=null;if(text)try{data=JSON.parse(text)}catch{}
 assert.ok(r.ok,'Local fixture request failed at '+path.split('?')[0]+' HTTP '+r.status);
 return data;
}
async function user(label){
 const email='vf-browser-'+label+'-'+randomUUID()+'@example.com';
 const result=await req('/auth/v1/admin/users','POST',{email,password:randomUUID()+randomUUID(),email_confirm:true},true);
 return {id:result.id,email};
}
async function findLink(email){
 for(let attempt=0;attempt<35;attempt++){
  const list=await (await fetch('http://127.0.0.1:54324/api/v1/messages')).json();
  const msg=(list.messages||[]).find(x=>(x.To||[]).some(y=>y.Address.toLowerCase()===email.toLowerCase()));
  if(msg){
   const detail=await (await fetch('http://127.0.0.1:54324/api/v1/message/'+msg.ID)).json();
   const link=(detail.Text||'').match(/https?:\/\/[^\s<>]+\/auth\/v1\/verify\?[^\s<>]+/)?.[0];
   if(link)return link;
  }
  await new Promise(resolve=>setTimeout(resolve,800));
 }
 throw Error('Local Mailpit email not delivered');
}
async function browserPage(browser,viewport){
 const context=await browser.newContext({viewport,serviceWorkers:'block'});
 await grantLoopbackAccess(context,app);
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin==='https://fkktmbffvwyhgcbppwtv.supabase.co')return route.abort();
  if(url.origin!==app||!url.pathname.endsWith('.html'))return route.continue();
  const original=await route.fetch();
  let html=(await original.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',auth)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  if(url.pathname==='/pro.html') html=html.replace("const redirect=new URL('auth-callback.html',location.href).href;", "const callback=new URL('auth-callback.html',location.href);callback.searchParams.set('qa_anon',"+JSON.stringify(anon)+");const redirect=callback.href;");
  await route.fulfill({response:original,body:html,contentType:'text/html'});
 });
 return {context,page:await context.newPage()};
}
async function login(page,email){
 await page.goto(app+'/pro.html',{waitUntil:'domcontentloaded'});
 await page.locator('#gate').waitFor({state:'visible',timeout:30000});
 await page.locator('#email').fill(email);
 await page.locator('#emailForm button').click();
 await page.getByText('Check your email for the sign-in link.').waitFor({timeout:15000});
 const flows=await page.evaluate(()=>Object.keys(localStorage).map(k=>k.match(/-flow-([A-Za-z0-9_-]{8,64})-code-verifier$/)?.[1]).filter(Boolean));
 assert.ok(flows.length,'Browser-owned PKCE verifier missing');
 const link=await findLink(email);
 assert.equal(new URL(link).origin,auth);
 const callback=new URL(new URL(link).searchParams.get('redirect_to'));
 assert.equal(callback.origin,app);
 assert.equal(callback.pathname,'/auth-callback.html');
 assert.ok(flows.includes(callback.searchParams.get('sb_flow_id')),'Callback flow must match browser verifier');
 const callbackSeen=page.waitForRequest(req=>{const u=new URL(req.url());return u.origin===app&&u.pathname==='/auth-callback.html'&&u.searchParams.has('code');});
 await page.goto(link,{waitUntil:'domcontentloaded'});
 await callbackSeen;
 await page.waitForURL(u=>u.origin===app&&u.pathname==='/pro.html',{timeout:30000});
 const identity=await page.evaluate(async({auth,anon})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const client=createClient(auth,anon,{auth:{detectSessionInUrl:false}});
  const session=await client.auth.getSession();
  if(session.error||!session.data.session)throw Error('Callback session missing');
  const verified=await client.auth.getUser();
  if(verified.error||!verified.data.user)throw Error('Server identity verification failed');
  return {email:verified.data.user.email,sessionEmail:session.data.session.user.email};
 },{auth,anon});
 assert.equal(identity.email,email);
 assert.equal(identity.sessionEmail,email);
 assert.equal(new URL(page.url()).hash,'');

}
function mark(label){console.log('PASS genuine local-browser '+label)}
async function main(){
 const owner=await user('owner'),vet=await user('vet'),customer=await user('customer');
 const now=new Date().toISOString();
 const inserted=await req('/rest/v1/clinics?select=*','POST',[{
  name:'SYNTHETIC QA Browser Clinic',doctor_details:'Synthetic local-only',
  address:'Synthetic Street',city:'Mumbai',state:'Maharashtra',pin_code:'400001',
  phone:'0000000000',latitude:19.0759,longitude:72.8777,consultation_fee_paise:0,
  services:['consultation'],species:['Dog'],doctor_name:'Synthetic QA Doctor',
  registration_number:'QA-FAKE-REGISTRATION',registration_authority:'Synthetic Testing',
  identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,
  clinic_checked_at:now,verification_status:'approved',active:true,published:true
 }],true);
 const clinic=inserted[0];
 await req('/rest/v1/vetnow_staff','POST',[
  {clinic_id:clinic.id,user_id:owner.id,professional_role:'clinic_owner'},
  {clinic_id:clinic.id,user_id:vet.id,professional_role:'veterinarian'}
 ],true);
 for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true});
 console.log('Browser: '+engine.name());
 try{
  const own=await browserPage(browser,{width:1440,height:900});
  own.page.on('pageerror',e=>console.log('LOCAL BROWSER ERROR '+e.message.slice(0,120)));
  try{
   await login(own.page,owner.email);
   await own.page.waitForTimeout(2500);
   const ownerUrl=new URL(own.page.url());
   const localAuthStorage=await own.page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('sb-')));
   console.log('LOCAL OWNER AUTH '+JSON.stringify({hashKeys:[...new URLSearchParams(ownerUrl.hash.slice(1)).keys()],storedSessionKeys:localAuthStorage.length,hashContainsError:ownerUrl.hash.includes('error')}));
   console.log('LOCAL OWNER UI '+JSON.stringify({path:new URL(own.page.url()).pathname,status:(await own.page.locator('#status').textContent()).slice(0,140),gate:await own.page.locator('#gate').isVisible(),denied:await own.page.locator('#denied').isVisible(),portal:await own.page.locator('#portal').isVisible()}));
   await own.page.locator('#portal').waitFor({state:'visible',timeout:35000});
   assert.ok((await own.page.locator('#clinicInfo').innerText()).includes('Clinic owner'));
   assert.equal(await own.page.locator('#navPrice').isVisible(),true);
   mark('verified PKCE callback and clinic-owner portal session');
   for(const viewport of [{width:1440,height:900},{width:768,height:1024},{width:390,height:844}]){
    await own.page.setViewportSize(viewport);
    assert.ok(await own.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Horizontal overflow '+viewport.width);
    mark('professional portal viewport '+viewport.width+'x'+viewport.height);
   }
   await own.page.reload({waitUntil:'domcontentloaded'});
   await own.page.locator('#portal').waitFor({state:'visible',timeout:35000});
   mark('real browser Auth session persists across reload');
   await own.page.locator('#logout').click();
   await own.page.locator('#gate').waitFor({state:'visible',timeout:25000});
   assert.equal(await own.page.locator('#portal').isVisible(),false);
   mark('real browser sign-out hides professional portal');
  }finally{await own.context.close();}
  const veterinary=await browserPage(browser,{width:768,height:1024});
  try{
   await login(veterinary.page,vet.email);
   await veterinary.page.locator('#portal').waitFor({state:'visible',timeout:35000});
   assert.equal(await veterinary.page.locator('#navPrice').isVisible(),false);
   mark('veterinarian portal restricts pricing administration');
   await req('/rest/v1/vetnow_staff?clinic_id=eq.'+clinic.id+'&user_id=eq.'+vet.id,'DELETE',undefined,true);
   await veterinary.page.reload({waitUntil:'domcontentloaded'});
   await veterinary.page.locator('#denied').waitFor({state:'visible',timeout:35000});
   assert.equal(await veterinary.page.locator('#portal').isVisible(),false);
   mark('real browser session loses portal access after role revocation');
  }finally{await veterinary.context.close();}
  const guest=await browserPage(browser,{width:390,height:844});
  try{
   await login(guest.page,customer.email);
   await guest.page.locator('#denied').waitFor({state:'visible',timeout:35000});
   assert.equal(await guest.page.locator('#portal').isVisible(),false);
   mark('authenticated customer denied professional portal');
  }finally{await guest.context.close();}
 }finally{await browser.close();}
 }
}
main().catch(e=>{console.error('FAIL local browser QA: '+String(e.message).replace(/[A-Za-z0-9_-]{32,}/g,'[REDACTED]'));process.exitCode=1});
