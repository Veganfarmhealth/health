const grantLoopbackAccess=require('./grant-loopback-access.cjs');
/* B-07 genuine Auth Chromium: customer support, privacy and admin six-width review. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium}=require('playwright');
const {upgradeToAal2}=require('./admin-aal2-fixture.cjs');
const base='http://127.0.0.1:54321',site='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Local Supabase keys required');if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==base)throw Error('Hosted project forbidden');
let count=0;function pass(name,ok){assert.ok(ok,name);count++;console.log('PASS B07 browser '+name)}
async function api(path,method='GET',body,token=anon){const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});let data;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status}}
async function user(label){const email='b07-browser-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();const made=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(made.ok&&made.data?.id);const signed=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(signed.ok&&signed.data?.access_token);return{id:made.data.id,email,password,token:signed.data.access_token,session:signed.data}}
async function browse(browser,who,path,width=390){const ctx=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce'});
 await grantLoopbackAccess(ctx,'http://127.0.0.1:4173');
await ctx.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
await ctx.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==site||!url.pathname.endsWith('.html'))return route.continue();const response=await route.fetch();const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);return route.fulfill({response,body,contentType:'text/html'})});
const page=await ctx.newPage();if(who){await page.goto(site+'/emergency.html',{waitUntil:'domcontentloaded'});await page.evaluate(async({base,anon,session})=>{const{createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');const client=createClient(base,anon);const r=await client.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});if(r.error||!r.data.session)throw Error('Local authenticated session unavailable')},{base,anon,session:who.session})}
await page.goto(site+'/'+path,{waitUntil:'domcontentloaded'});return{ctx,page}}
(async()=>{const [admin,customer,outsider]=await Promise.all(['admin','customer','outsider'].map(user));assert.ok((await api('/rest/v1/admin_users','POST',{user_id:admin.id},service)).ok);
 const passwordOnlyAdmin={...admin,session:{...admin.session}};
 await upgradeToAal2(admin,anon);
 admin.session={...admin.session,access_token:admin.token,refresh_token:admin.refreshToken};
const adminAuth=await api('/rest/v1/rpc/check_health_admin','POST',{},admin.token);pass('synthetic administrator session passes genuine platform RPC',adminAuth.ok&&adminAuth.data===true);
const browser=await chromium.launch();try{
 const owner=await browse(browser,customer,'support.html');
 try{const p=owner.page;await p.locator('#workspace').waitFor({state:'visible',timeout:25000});
  await p.locator('#subject').fill('Synthetic owner support request');await p.locator('#description').fill('Testing real authenticated customer support ticket submission in disposable QA.');
  await p.locator('#submit').click();await p.getByText('Created ticket VFH-S-', {exact:false}).waitFor({timeout:25000});
  await p.locator('#tickets article').first().waitFor({state:'visible',timeout:25000});
  pass('customer submits support ticket via authenticated browser',
    await p.locator('#tickets article').count()===1);
  await p.getByRole('button',{name:'Open conversation'}).click();await p.locator('#conversation').waitFor({state:'visible',timeout:25000});
  await p.locator('#replyText').fill('Customer browser reply on persisted ticket.');await p.locator('#replyButton').click();
  await p.getByText('Customer browser reply on persisted ticket.',{exact:false}).waitFor({timeout:25000});
  pass('customer reply persisted and displayed',await p.locator('#messages').innerText().then(v=>v.includes('Customer browser reply')));
  for(const width of [320,360,390,430,768,1440]){await p.setViewportSize({width,height:900});pass('customer support fits '+width+' pixels',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));}
  await p.reload();await p.locator('#workspace').waitFor({state:'visible',timeout:25000});
  await p.locator('#tickets article').first().waitFor({state:'visible',timeout:25000});
  pass('support ticket persists through browser reload',await p.locator('#tickets article').count()===1);
 }finally{await owner.ctx.close()}
 const privacy=await browse(browser,customer,'privacy-requests.html');
 try{const p=privacy.page;await p.locator('#workspace').waitFor({state:'visible',timeout:25000});await p.locator('#details').fill('Please review my private synthetic data access request.');await p.locator('#submit').click();
  await p.getByText('Privacy request received: VFH-P-',{exact:false}).waitFor({timeout:25000});
  await p.locator('#history article').first().waitFor({state:'visible',timeout:25000});
  pass('privacy request persisted via authenticated customer form',await p.locator('#history article').count()===1);
  p.once('dialog',d=>d.accept());await p.getByRole('button',{name:'Cancel this request'}).click();await p.getByText('Privacy request cancelled.',{exact:false}).waitFor({timeout:25000});pass('owner cancels pending request via authenticated browser',true);
  await p.locator('#kind').selectOption('data_correction');
  await p.locator('#details').fill('Please correct my synthetic contact details after independent identity review.');
  await p.locator('#submit').click();
  await p.getByText('Privacy request received: VFH-P-',{exact:false}).waitFor({timeout:25000});
  await p.getByText('data correction · pending',{exact:false}).waitFor({timeout:25000});
  pass('separate pending correction request remains available for independent administrator review',
    (await p.locator('#history').innerText()).includes('data correction · pending'));
 }finally{await privacy.ctx.close()}
 const adminSupport=await browse(browser,admin,'admin-support.html');const adminErrors=[];adminSupport.page.on('pageerror',e=>adminErrors.push(String(e)));adminSupport.page.on('console',m=>{if(m.type()==='error')adminErrors.push('CONSOLE '+m.text())});adminSupport.page.on('requestfailed',req=>adminErrors.push('NETWORK '+req.url().slice(0,100)+' '+req.failure()?.errorText));
 try{const p=adminSupport.page;try{await p.locator('#workspace').waitFor({state:'visible',timeout:25000})}catch(err){throw Error('Support administrator initialization: '+(await p.locator('#status').innerText())+' | errors='+adminErrors.join(' | ')+' | scripts='+JSON.stringify(await p.evaluate(()=>Array.from(document.scripts).map(s=>({type:s.type,src:s.src,length:s.textContent.length}))))+' | url='+p.url()+' '+err.message)};await p.locator('#results article').first().waitFor({state:'visible',timeout:25000});
  pass('administrator can access support ticket queue',await p.locator('#results article').count()>=1);
  await p.locator('#results article button').first().click();await p.locator('#case').waitFor({state:'visible',timeout:25000});
  await p.locator('#nextState').selectOption('pending');await p.locator('#note').fill('Synthetic independent private support decision for authenticated browser regression.');await p.locator('#decision button').click();
  await p.getByText('Private case decision and audit recorded.',{exact:false}).waitFor({timeout:25000});pass('administrator records actual audited ticket decision',true);
 }finally{await adminSupport.ctx.close()}
 const aal1Privacy=await browse(browser,passwordOnlyAdmin,'admin-privacy-requests.html');
 try{await aal1Privacy.page.getByText('Administrator authenticator verification required.',{exact:false}).waitFor({timeout:25000});pass('AAL1 admin cannot view private review workspace',await aal1Privacy.page.locator('#workspace').isHidden())}finally{await aal1Privacy.ctx.close()}
 const adminPrivacy=await browse(browser,admin,'admin-privacy-requests.html');
 try{const p=adminPrivacy.page;await p.locator('#workspace').waitFor({state:'visible',timeout:25000});
  await p.locator('#results article').first().waitFor({state:'visible',timeout:25000});
  pass('administrator can view customer private request queue',await p.locator('#results article').count()>=1);
  await p.locator('#results article textarea').first().fill('Reviewing synthetic identity and retention obligations before further processing.');
  await p.locator('#results article button').first().click();await p.getByText('Independent privacy review recorded',{exact:false}).waitFor({timeout:25000});
  pass('admin review updates persisted privacy lifecycle',true);
 }finally{await adminPrivacy.ctx.close()}
 const denied=await browse(browser,outsider,'admin-support.html');
 try{await denied.page.getByText('Administrator access revoked.',{exact:false}).waitFor({timeout:25000});pass('ordinary customer cannot access support admin controls',await denied.page.locator('#workspace').isHidden())}finally{await denied.ctx.close()}
 const deniedPrivacy=await browse(browser,outsider,'admin-privacy-requests.html');
 try{await deniedPrivacy.page.getByText('Administrator permission required.',{exact:false}).waitFor({timeout:25000});pass('ordinary customer cannot access privacy admin controls',await deniedPrivacy.page.locator('#workspace').isHidden())}finally{await deniedPrivacy.ctx.close()}
}finally{await browser.close()}
console.log('B07 AUTHENTICATED BROWSER '+count+' PASS');
})().catch(e=>{console.error('FAIL B07 browser '+String(e.stack||e).replace(/[A-Za-z0-9_-]{60,}/g,'[REDACTED]'));process.exitCode=1});
