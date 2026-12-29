/* Feature 10: password-recovery link is delivered, single-use, and changes the real local Auth password.
 * Runs only against disposable Supabase + Mailpit. No hosted endpoint or credential is used.
 */
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Disposable local Supabase credentials are required');
let passed=0;
function pass(label,ok){assert.ok(ok,label);passed++;console.log('PASS Auth recovery '+label)}
async function request(path,method='POST',body,token=anon,key=anon){
 const r=await fetch(base+path,{method,headers:{apikey:key,Authorization:'Bearer '+token,Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data=null;try{data=await r.json()}catch{}
 return{ok:r.ok,status:r.status,data};
}
async function waitForRecovery(email){
 for(let i=0;i<40;i++){
  const r=await fetch('http://127.0.0.1:54324/api/v1/messages');
  assert.ok(r.ok,'Local Mailpit API must be available');
  const list=await r.json();
  const msg=(list.messages||[]).find(m=>(m.To||[]).some(t=>t.Address.toLowerCase()===email.toLowerCase()));
  if(msg){
   const detail=await(await fetch('http://127.0.0.1:54324/api/v1/message/'+msg.ID)).json();
   const raw=detail.Text||detail.HTML||'';
   const link=raw.replaceAll('&amp;','&').match(/https?:\/\/[^\s<>"]+\/auth\/v1\/verify\?[^\s<>"]+/)?.[0]?.replace(/[),.;]+$/,'');
   if(link)return link;
  }
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 throw Error('Recovery email was not delivered to local Mailpit');
}
(async()=>{
 const email='vfh-recovery-'+randomUUID()+'@example.com';
 const oldPassword='Old-'+randomUUID().replaceAll('-','');
 const newPassword='New-'+randomUUID().replaceAll('-','');
 const created=await request('/auth/v1/admin/users','POST',{email,password:oldPassword,email_confirm:true},service,service);
 const createdId=created.data?.id||created.data?.user?.id;
 if(!created.ok||!createdId) console.error('LOCAL RECOVERY USER CREATE DIAGNOSTIC '+JSON.stringify({status:created.status,code:created.data?.code,errorCode:created.data?.error_code,error:created.data?.error,message:created.data?.msg||created.data?.message,keys:Object.keys(created.data||{})}));
 assert.ok(created.ok&&createdId,'Synthetic local account created');
 pass('test identity is created in disposable local GoTrue',true);
 const recovery=await request('/auth/v1/recover?redirect_to='+encodeURIComponent(app+'/'),'POST',{email});
 pass('recovery request accepted for existing account',recovery.ok);
 const link=await waitForRecovery(email);
 const parsed=new URL(link);
 pass('recovery email uses local Auth verify endpoint',parsed.origin===base&&parsed.pathname==='/auth/v1/verify');
 pass('recovery link does not embed credentials or service keys',!/(sb_secret_|service_role|service_role_key)/i.test(link));
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const response=await page.goto(link,{waitUntil:'domcontentloaded'});
  pass('real Chromium consumes recovery email link',!!response&&response.status()<400);
  const state=await page.evaluate(()=>({origin:location.origin,hash:location.hash}));
  pass('recovery returns browser to configured local site',state.origin===app);
  const hash=new URLSearchParams(state.hash.replace(/^#/,''));
  const access=hash.get('access_token');
  pass('recovery callback supplies a real one-time recovery session',!!access&&hash.get('type')==='recovery');
  const updated=await request('/auth/v1/user','PUT',{password:newPassword},access);
  pass('recovery session changes the actual Auth password',updated.ok&&updated.data?.id===createdId);
  const newLogin=await request('/auth/v1/token?grant_type=password','POST',{email,password:newPassword});
  pass('new password authenticates successfully',newLogin.ok&&newLogin.data?.access_token);
  const oldLogin=await request('/auth/v1/token?grant_type=password','POST',{email,password:oldPassword});
  pass('old password is rejected after recovery',!oldLogin.ok);
  const replay=await fetch(link,{redirect:'manual'});
  const redirect=replay.headers.get('location');
  const rejected=redirect?new URL(redirect,base):null;
  const params=rejected?new URLSearchParams(rejected.hash.slice(1)):new URLSearchParams();
  const errorCode=params.get('error_code')||rejected?.searchParams.get('error_code');
  pass('same recovery link cannot be consumed twice',replay.status>=400||(replay.status>=300&&replay.status<400&&rejected?.origin===app&&errorCode==='otp_expired'&&!params.has('access_token')&&!rejected.searchParams.has('code')&&!rejected.searchParams.has('access_token')));
  pass('mobile recovery journey has no horizontal overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
 }finally{await browser.close()}
 console.log('FEATURE10 PASSWORD RECOVERY TOTAL '+passed+' PASSED; genuine local Auth, Mailpit and Chromium');
})().catch(error=>{console.error('FAIL Auth recovery '+String(error.message||error).replace(/[A-Za-z0-9_-]{48,}/g,'[REDACTED]'));process.exitCode=1});
