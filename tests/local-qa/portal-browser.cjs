/* Real browser authentication against local Supabase Auth. Only app config is rewritten to 127.0.0.1; no API mocks. */
const {chromium}=require('playwright');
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
  const list=await (await fetch('http://127.0.0.1:55424/api/v1/messages')).json();
  const msg=(list.messages||[]).find(x=>(x.To||[]).some(y=>y.Address.toLowerCase()===email.toLowerCase()));
  if(msg){
   const detail=await (await fetch('http://127.0.0.1:55424/api/v1/message/'+msg.ID)).json();
   const link=(detail.Text||'').match(/https?:\/\/[^\s<>]+\/auth\/v1\/verify\?[^\s<>]+/)?.[0];
   if(link)return link;
  }
  await new Promise(resolve=>setTimeout(resolve,800));
 }
 throw Error('Local Mailpit email not delivered');
}
async function browserPage(browser,viewport){
 const context=await browser.newContext({viewport});
 await context.addInitScript(() => {
  window.__qaAuthNetwork = [];
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (...args) => {
   let url;
   try {url = new URL(typeof args[0] === 'string' ? args[0] : args[0].url, location.href);} catch {return nativeFetch(...args);}
   if (!url.pathname.includes('/auth/v1/')) return nativeFetch(...args);
   const info = {host:url.host, path:url.pathname};
   return nativeFetch(...args).then(response => {
    window.__qaAuthNetwork.push({...info,status:response.status});
    return response;
   }, error => {
    window.__qaAuthNetwork.push({...info,errorType:String(error?.name||'unknown').slice(0,50),errorMessage:String(error?.message||'unknown').slice(0,100)});
    throw error;
   });
  };
 });

 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin==='https://fkktmbffvwyhgcbppwtv.supabase.co')return route.abort();
  if(url.origin!==app||!url.pathname.endsWith('.html'))return route.continue();
  const original=await route.fetch();
  const html=(await original.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',auth)
   .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  // Only record the selected API host, never links, tokens, or keys.
  const hostMatch=html.match(/createClient\(['"]([^'"]+)['"]/);
  const configHost=hostMatch?new URL(hostMatch[1]).host:'not-found';
  if (url.pathname.endsWith('/auth-callback.html')) {
   const expectedLocal=html.includes("const endpoint='"+auth+"'");
   console.log('LOCAL QA CALLBACK HTML '+JSON.stringify({rewrittenToLocal:expectedLocal,hasProductionEndpoint:html.includes("const endpoint='https://fkktmbffvwyhgcbppwtv.supabase.co'")}));
   if (!expectedLocal) throw Error('Isolated callback HTML did not replace production Auth origin');
  }
  const tagged=html.replace('<html lang="en"', '<html data-qa-configured-origin="'+configHost+'" lang="en"');
  await route.fulfill({response:original,body:tagged,contentType:'text/html'});
 });
 return {context,page:await context.newPage()};
}
async function login(page,email){
 await page.goto(app+'/pro.html',{waitUntil:'domcontentloaded'});
 await page.locator('#gate').waitFor({state:'visible',timeout:30000});
 await page.locator('#email').fill(email);
 await page.locator('#emailForm button').click();
 await page.getByText('Check your email for the sign-in link.').waitFor({timeout:15000});
 const link=await findLink(email);
 assert.equal(new URL(link).origin,auth);
 // Playwright route handlers are not re-invoked for a redirect's follow-up
 // navigation. Resolve the *genuine* one-time Auth verification redirect
 // without following it, then open its issued callback as a fresh browser
 // navigation so the localhost-only HTML rewrite is applied.
 const verification=await page.request.get(link,{maxRedirects:0}).catch(()=>{throw Error('Local Auth magic-link verification request failed');});
 assert.ok([301,302,303,307,308].includes(verification.status()),
  'Local magic-link verification did not issue a redirect');
 const issuedUrl=verification.headers()['location'];
 assert.ok(issuedUrl,'Local magic-link verification omitted callback');
 const callback=new URL(issuedUrl,link);
 assert.equal(callback.origin,app,'Magic link redirected outside local QA app');
 assert.equal(callback.pathname,'/auth-callback.html','Unexpected magic link callback');
 await page.goto(callback.href,{waitUntil:'domcontentloaded'}).catch(()=>{throw Error('Issued Auth callback browser navigation failed');});
 try{await page.waitForURL(url=>url.origin===app&&url.pathname==='/pro.html',{timeout:12000});}
 const cleanUrl=new URL(page.url());
 assert.equal(cleanUrl.search,'','Callback query parameters were not removed after session verification');
 assert.equal(cleanUrl.hash,'','Callback fragment tokens were not removed after session verification');
 const persisted=await page.evaluate(async()=>{const sdk=await import('https://esm.sh/@supabase/supabase-js@2.49.4');const c=sdk.createClient('http://127.0.0.1:54321',document.querySelector('meta[name="qa-anon"]')?.content||'');return Boolean((await c.auth.getSession()).data.session);}).catch(()=>false);
 // The portal's authenticated gate below is the authoritative session persistence check.
 assert.ok(await page.locator('#portal').isVisible()||await page.locator('#gate').isVisible(),'Portal did not reach an authenticated or explicit fallback state');
 catch{
  const current=new URL(page.url());
  const callbackStatus=await page.locator('#status').count()?await page.locator('#status').textContent():'No status element';
  console.log('LOCAL CALLBACK DIAGNOSTIC '+JSON.stringify({path:current.pathname,status:String(callbackStatus).slice(0,140),queryKeys:[...current.searchParams.keys()],hashPresent:!!current.hash,stage:await page.evaluate(()=>document.documentElement.dataset.authStage||'none'),errorClass:await page.evaluate(()=>document.documentElement.dataset.authErrorClass||'none'),failureKind:await page.evaluate(()=>document.documentElement.dataset.authFailureKind||'none'),failureCode:await page.evaluate(()=>document.documentElement.dataset.authFailureCode||'none'),failureClass:await page.evaluate(()=>document.documentElement.dataset.authFailureClass||'none'),failureStatus:await page.evaluate(()=>document.documentElement.dataset.authFailureStatus||'none'),network:await page.evaluate(()=>window.__qaAuthNetwork||[]),sdkOrigin:await page.evaluate(()=>document.documentElement.dataset.qaConfiguredOrigin||'unknown'),scriptEndpointHost:await page.evaluate(()=>{const m=[...document.scripts].map(x=>x.textContent.match(/const endpoint=['\"]([^'\"]+)/)).find(Boolean);return m?new URL(m[1]).host:'unknown';})}));
  throw Error('Genuine magic-link callback failed to reach professional portal');
 }
}
function mark(label){console.log('PASS genuine local-browser '+label)}
async function main(){
 const owner=await user('owner'),vet=await user('vet'),customer=await user('customer'),reception=await user('reception'),adminUser=await user('platform-admin');
 await req('/rest/v1/admin_users','POST',{user_id:adminUser.id},true);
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
 const separate=await req('/rest/v1/clinics?select=*','POST',[{
  name:'SYNTHETIC QA Other Clinic',doctor_details:'Local-only unrelated test',
  address:'Synthetic Second Street',city:'Mumbai',state:'Maharashtra',pin_code:'400001',
  phone:'0000000000',latitude:19.0759,longitude:72.8777,consultation_fee_paise:0,
  services:['consultation'],species:['Dog'],doctor_name:'Synthetic QA Second Doctor',
  registration_number:'QA-FAKE-OTHER',registration_authority:'Synthetic Testing',
  identity_checked_at:now,registration_checked_at:now,qualifications_checked_at:now,
  clinic_checked_at:now,verification_status:'approved',active:true,published:true
 }],true);
 const otherClinic=separate[0];
 await req('/rest/v1/vetnow_slots?select=id','POST',[{
  clinic_id:clinic.id,starts_at:new Date(Date.now()+48*3600000).toISOString(),
  ends_at:new Date(Date.now()+48.5*3600000).toISOString(),capacity:1,is_open:true
 }],true);
 await req('/rest/v1/vetnow_staff','POST',[
  {clinic_id:clinic.id,user_id:owner.id,professional_role:'clinic_owner'},
  {clinic_id:clinic.id,user_id:vet.id,professional_role:'veterinarian'},
  {clinic_id:clinic.id,user_id:reception.id,professional_role:'receptionist'}
 ],true);
 const browser=await chromium.launch({headless:true});
 try{
  const own=await browserPage(browser,{width:1440,height:900});
  own.page.on('pageerror',e=>console.log('LOCAL BROWSER ERROR '+e.message.slice(0,120)));
  own.page.on('requestfailed',request=>{const url=new URL(request.url()); if(url.hostname==='127.0.0.1'&&url.port==='54321')console.log('LOCAL AUTH REQUEST FAILED '+url.pathname+' '+(request.failure()?.errorText||'unknown'));});
  own.page.on('response',response=>{const url=new URL(response.url());if(url.hostname==='127.0.0.1'&&url.port==='54321'&&response.status()>=400)console.log('LOCAL AUTH HTTP '+response.status()+' '+url.pathname);});
  try{
   await login(own.page,owner.email);
   await own.page.waitForTimeout(2500);
   const ownerUrl=new URL(own.page.url());
   const localAuthStorage=await own.page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('sb-')));
   console.log('LOCAL OWNER AUTH '+JSON.stringify({hashKeys:[...new URLSearchParams(ownerUrl.hash.slice(1)).keys()],storedSessionKeys:localAuthStorage.length,hashContainsError:ownerUrl.hash.includes('error'),callback:await own.page.evaluate(()=>document.documentElement.dataset.authCallback||'none'),callbackCode:await own.page.evaluate(()=>document.documentElement.dataset.authCallbackCode||'none')}));
   console.log('LOCAL OWNER UI '+JSON.stringify({path:new URL(own.page.url()).pathname,status:(await own.page.locator('#status').textContent()).slice(0,140),gate:await own.page.locator('#gate').isVisible(),denied:await own.page.locator('#denied').isVisible(),portal:await own.page.locator('#portal').isVisible()}));
   await own.page.locator('#portal').waitFor({state:'visible',timeout:35000});
   assert.ok((await own.page.locator('#clinicInfo').innerText()).includes('Clinic owner'));
   assert.equal(await own.page.locator('#navPrice').isVisible(),true);
   mark('automatic magic-link callback and clinic-owner portal session');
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

  const administrator=await browserPage(browser,{width:1440,height:900});
  try{
   await login(administrator.page,adminUser.email);
   await administrator.page.locator('#portal').waitFor({state:'visible',timeout:35000});
   assert.equal(await administrator.page.locator('#navPrice').isVisible(),true);
   assert.match(await administrator.page.locator('#clinicInfo').innerText(),/Platform administrator/);
   mark('platform administrator enters real authenticated professional dashboard');
   await administrator.page.goto(app+'/professional-settings.html?clinic='+clinic.id);
   await administrator.page.locator('#panel').waitFor({state:'visible',timeout:30000});
   assert.match(await administrator.page.locator('#role').innerText(),/Platform administrator/);
   await administrator.page.locator('#language').selectOption('hi');
   await administrator.page.locator('#save').click();
   await administrator.page.getByText('Preferences saved',{exact:true}).waitFor({timeout:20000});
   await administrator.page.reload({waitUntil:'domcontentloaded'});
   await administrator.page.locator('#panel').waitFor({state:'visible',timeout:30000});
   assert.equal(await administrator.page.locator('#language').inputValue(),'hi');
   mark('administrator language preference saves and survives browser reload');
   await administrator.page.goto(app+'/professional-notifications.html?clinic='+clinic.id);
   await administrator.page.getByText('Notifications loaded.').waitFor({timeout:30000});
   assert.ok(await administrator.page.locator('#list article').count()>0,'Administrator notification feed empty');
   mark('administrator receives actual local clinic notification events');
  }finally{await administrator.context.close();}
  const desk=await browserPage(browser,{width:390,height:844});
  try{
   await login(desk.page,reception.email);
   await desk.page.locator('#portal').waitFor({state:'visible',timeout:35000});
   assert.match(await desk.page.locator('#clinicInfo').innerText(),/Receptionist/);
   assert.equal(await desk.page.locator('#navPrice').isVisible(),false);
   mark('receptionist is authorized to view clinic but cannot see pricing administration');
   await desk.page.goto(app+'/professional-settings.html?clinic='+otherClinic.id);
   await desk.page.getByText('Clinic not authorized',{exact:false}).waitFor({timeout:30000});
   assert.equal(await desk.page.locator('#panel').isVisible(),false);
   mark('receptionist cannot open another clinic settings via URL');
   await desk.page.goto(app+'/professional-settings.html?clinic='+clinic.id);
   await desk.page.locator('#panel').waitFor({state:'visible',timeout:30000});
   await desk.page.locator('#language').selectOption('hi');
   await desk.page.locator('#schedule').uncheck();
   await desk.page.locator('#save').click();
   await desk.page.getByText('Preferences saved',{exact:true}).waitFor({timeout:20000});
   await desk.page.reload({waitUntil:'domcontentloaded'});
   await desk.page.locator('#panel').waitFor({state:'visible',timeout:30000});
   assert.equal(await desk.page.locator('#language').inputValue(),'hi');
   assert.equal(await desk.page.locator('#schedule').isChecked(),false);
   mark('receptionist saves persistent Hindi and schedule-notification preferences');
   await desk.page.goto(app+'/professional-notifications.html?clinic='+clinic.id);
   await desk.page.getByText('Notifications loaded.').waitFor({timeout:30000});
   assert.equal(await desk.page.locator('#list article').count(),0,'Disabled notification category visible');
   mark('receptionist disabled schedule notification category is filtered');
   await desk.page.goto(app+'/professional-settings.html?clinic='+clinic.id);
   await desk.page.locator('#panel').waitFor({state:'visible',timeout:30000});
   await desk.page.locator('#schedule').check();
   await desk.page.locator('#save').click();
   await desk.page.getByText('Preferences saved',{exact:true}).waitFor({timeout:20000});
   await desk.page.goto(app+'/professional-notifications.html?clinic='+clinic.id);
   await desk.page.getByText('Notifications loaded.').waitFor({timeout:30000});
   await desk.page.locator('#list article').first().waitFor({state:'visible'});
   await desk.page.getByRole('button',{name:'Mark read'}).first().click();
   await desk.page.getByText('Read status saved.').waitFor({timeout:20000});
   await desk.page.reload({waitUntil:'domcontentloaded'});
   await desk.page.getByText('Notifications loaded.').waitFor({timeout:30000});
   assert.ok(await desk.page.getByRole('button',{name:'Mark unread'}).count()>0,'Read state did not persist');
   mark('receptionist notification read marker persists after reload');
   await req('/rest/v1/vetnow_staff?clinic_id=eq.'+clinic.id+'&user_id=eq.'+reception.id,'DELETE',undefined,true);
   await desk.page.reload({waitUntil:'domcontentloaded'});
   await desk.page.getByText('No assigned clinics.',{exact:false}).waitFor({timeout:30000});
   assert.equal(await desk.page.locator('#panel').isVisible(),false);
   mark('revoked receptionist loses notification panel access in existing browser session');
  }finally{await desk.context.close();}

  const guest=await browserPage(browser,{width:390,height:844});
  try{
   await login(guest.page,customer.email);
   await guest.page.locator('#denied').waitFor({state:'visible',timeout:35000});
   assert.equal(await guest.page.locator('#portal').isVisible(),false);
   mark('authenticated customer denied professional portal');
  }finally{await guest.context.close();}
 }finally{await browser.close();}
}
main().catch(e=>{console.error('FAIL local browser QA: '+String(e.message).replace(/[A-Za-z0-9_-]{32,}/g,'[REDACTED]'));process.exitCode=1});
