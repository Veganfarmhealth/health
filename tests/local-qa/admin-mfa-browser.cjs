/* Browser exercise of the actual legacy administrator MFA gate.
 * Uses real local GoTrue identities, real TOTP, and unmodified Auth/RLS APIs.
 * The page is only reconfigured to disposable 127.0.0.1 services.
 */
const assert=require('node:assert/strict');
const {randomUUID,createHmac}=require('node:crypto');
const {chromium}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const site='http://127.0.0.1:4173',api='http://127.0.0.1:54321';
const hosted='https://fkktmbffvwyhgcbppwtv.supabase.co';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
const checkDiscovery=process.env.QA_ADMIN_AAL2_DISCOVERY==='1';
if(!anon||!service||process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==api)
 throw Error('Local-only administrator MFA browser test');
let count=0;
function pass(msg,condition){assert.ok(condition,msg);count++;console.log('PASS admin MFA browser '+msg);}
async function createUser(label,admin=false){
 const email='vfh-browser-mfa-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const r=await fetch(api+'/auth/v1/admin/users',{method:'POST',headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},body:JSON.stringify({email,password,email_confirm:true})});
 const data=await r.json();assert.ok(r.ok&&data.id,'GoTrue test user');
 if(admin){
  const role=await fetch(api+'/rest/v1/admin_users',{method:'POST',headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},body:JSON.stringify({user_id:data.id})});
  assert.ok(role.ok,'Server-assigned administrator role');
 }
 return {email,password};
}
function totp(secret){
 const letters='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
 let bits=0,value=0,bytes=[];
 for(const x of secret.replace(/=+$/,'').toUpperCase()){
  const i=letters.indexOf(x);if(i<0)throw Error('Invalid authenticator secret');
  value=(value<<5)|i;bits+=5;if(bits>=8){bits-=8;bytes.push((value>>>bits)&255);}
 }
 const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
 const h=createHmac('sha1',Buffer.from(bytes)).update(b).digest();const offset=h[h.length-1]&15;
 return String((h.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
async function context(browser){
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
 await grantLoopbackAccess(ctx,site);
 await ctx.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin===site&&(u.pathname==='/admin.html'||u.pathname==='/admin-account-discovery.html')){
   const real=await fetch(u.href);const source=await real.text();
   const html=source.replaceAll(hosted,api).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
   return route.fulfill({status:real.status,contentType:'text/html',body:html});
  }
  if(u.origin===hosted)return route.abort();
  return route.continue();
 });
 const page=await ctx.newPage();await page.goto(site+'/admin.html',{waitUntil:'domcontentloaded'});
 return {ctx,page};
}
async function password(page,user){
 await page.locator('input[name=email]').fill(user.email);
 await page.locator('input[name=password]').fill(user.password);
 await page.locator('#auth button[type=submit], #auth button:not([type])').first().click();
}
(async()=>{
 const [first,second,customer]=await Promise.all([createUser('first',true),createUser('second',true),createUser('customer')]);
 const browser=await chromium.launch();
 try{
  const one=await context(browser);
  try{
   await password(one.page,first);
   await one.page.locator('#mfaGate').waitFor({state:'visible',timeout:30000});
   pass('AAL1 administrator cannot see privileged workspace',await one.page.locator('#panel').isHidden());
   if(checkDiscovery){
    await one.page.goto(site+'/admin-account-discovery.html',{waitUntil:'domcontentloaded'});
    await one.page.getByText('Administrator authenticator verification required.',{exact:false}).waitFor({timeout:20000});
    pass('AAL1 admin blocked by protected account discovery UI',await one.page.locator('#workspace').isHidden());
    await one.page.goto(site+'/admin.html',{waitUntil:'domcontentloaded'});
    await one.page.locator('#mfaGate').waitFor({state:'visible',timeout:20000});
   }
   await one.page.locator('#mfaEnroll').click();
   await one.page.locator('#mfaSecret').waitFor({state:'visible',timeout:20000});
   const secretText=await one.page.locator('#mfaSecret').innerText();
   const secret=secretText.match(/setup key into your authenticator app: ([A-Z2-7]+)/i)?.[1];
   assert.ok(secret,'Actual GoTrue TOTP secret must be visible only during enrollment');
   const current=totp(secret),invalid=String((Number(current)+1)%1000000).padStart(6,'0');
   await one.page.locator('#mfaCode').fill(invalid);
   await one.page.locator('#mfaForm button[type=submit]').click();
   await one.page.getByText('Authenticator verification failed. Check your code.').waitFor({timeout:20000});
   pass('wrong authenticator code cannot unlock dashboard',await one.page.locator('#panel').isHidden());
   await one.page.locator('#mfaCode').fill(totp(secret));
   await one.page.locator('#mfaForm button[type=submit]').click();
   await one.page.locator('#panel').waitFor({state:'visible',timeout:30000});
   pass('real TOTP verification unlocks assigned administrator dashboard',await one.page.locator('#mfaGate').isHidden());
   const aal=await one.page.evaluate(async({api,anon})=>{
    const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
    const db=createClient(api,anon);const result=await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if(result.error)throw result.error;return result.data.currentLevel;
   },{api,anon});
   pass('verified administrator browser session actually has AAL2',aal==='aal2');
   if(checkDiscovery){
    await one.page.goto(site+'/admin-account-discovery.html',{waitUntil:'domcontentloaded'});
    await one.page.getByText('Authorized registered-account search completed.').waitFor({timeout:30000});
    pass('AAL2 admin may read server-filtered account directory',await one.page.locator('#workspace').isVisible()&&await one.page.locator('#count').innerText()!=='');
    await one.page.goto(site+'/admin.html',{waitUntil:'domcontentloaded'});
    await one.page.locator('#panel').waitFor({state:'visible',timeout:30000});
   }
   await one.page.reload({waitUntil:'domcontentloaded'});
   await one.page.locator('#panel').waitFor({state:'visible',timeout:30000});
   pass('reload retains authenticated AAL2 session',true);
   await one.page.locator('#logout').click();
   await one.page.locator('#login').waitFor({state:'visible',timeout:30000});
   pass('logout conceals privileged data',await one.page.locator('#panel').isHidden());
  }finally{await one.ctx.close();}
  const two=await context(browser);
  try{
   await password(two.page,second);
   await two.page.locator('#mfaGate').waitFor({state:'visible',timeout:30000});
   pass('second administrator requires own authenticator enrollment',
     await two.page.locator('#mfaEnroll').isVisible()&&await two.page.locator('#panel').isHidden());
  }finally{await two.ctx.close();}
  const unauthorized=await context(browser);
  try{
   await password(unauthorized.page,customer);
   await unauthorized.page.getByText('Administrator permission denied.').waitFor({timeout:20000});
   pass('authenticated customer denied admin workspace and MFA enrollment',
    await unauthorized.page.locator('#panel').isHidden()&&await unauthorized.page.locator('#mfaGate').isHidden());
  }finally{await unauthorized.ctx.close();}
 }finally{await browser.close();}
 console.log('B-FINAL ADMIN MFA REAL BROWSER '+count+' PASSED; backend AAL2 policy gates remain separately required');
})().catch(error=>{console.error('FAIL admin MFA browser '+String(error.message||error).replace(/[A-Za-z0-9_-]{45,}/g,'[REDACTED]'));process.exitCode=1;});
