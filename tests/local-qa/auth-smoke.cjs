const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');
const base = 'http://127.0.0.1:54321';
const key = process.env.QA_ANON_KEY;
const admin = process.env.QA_SERVICE_KEY;
if (!key || !admin) throw Error('Local keys missing');
async function api(path, body, token=key, method='POST', apikey=key) {
 const r = await fetch(base+path,{method,headers:{apikey,Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!r.ok) throw Error('Auth endpoint '+path.split('?')[0]+' HTTP '+r.status);
 return r.status===204?null:r.json();
}
let authStage='initialize';
(async()=>{
 const password=randomUUID()+randomUUID();
 authStage='password-and-refresh';
 for(const role of ['platform-admin','clinic-owner','clinic-admin','vet','receptionist','customer','unauthorized']){
  const email=role+'-'+randomUUID()+'@example.com';
  const user=await api('/auth/v1/admin/users',{email,password,email_confirm:true},admin,'POST',admin);
  const session=await api('/auth/v1/token?grant_type=password',{email,password});
  assert.equal((await api('/auth/v1/user',undefined,session.access_token,'GET')).id,user.id);
  const refreshed=await api('/auth/v1/token?grant_type=refresh_token',{refresh_token:session.refresh_token});
  assert.ok(refreshed.access_token);
  await api('/auth/v1/logout',undefined,refreshed.access_token);
  console.log('PASS genuine password session and refresh: '+role+' (identity only; role not assigned)');
 }
 authStage='otp-issue';
 const email='mail-'+randomUUID()+'@example.com';
 await api('/auth/v1/otp',{email,create_user:true});
 authStage='mailpit-lookup';
 let link;
 for(let i=0;i<30&&!link;i++){
  const r=await fetch('http://127.0.0.1:54324/api/v1/messages');
  const data=await r.json();
  const msg=data.messages.find(m=>m.To.some(t=>t.Address===email));
  if(msg){
   const detail=await (await fetch('http://127.0.0.1:54324/api/v1/message/'+msg.ID)).json();
   link=(detail.Text||'').match(/https?:\/\/[^\s<>]+\/auth\/v1\/verify\?[^\s<>]+/)?.[0];
  }
  if(!link)await new Promise(r=>setTimeout(r,1000));
 }
 assert.ok(link,'Mailpit magic link missing');
 assert.equal(new URL(link).origin,base);
 authStage='magic-link-verification';
 // Follow the real one-use GoTrue link, but do not require the external
 // configured Site URL to be running inside the disposable test environment.
 const verified=await fetch(link,{redirect:'manual'});
 assert.ok(verified.status>=300&&verified.status<400,'Magic link verification did not redirect');
 const destination=verified.headers.get('location');
 assert.ok(destination,'Magic link verification redirect missing');
 const params=new URLSearchParams(new URL(destination,base).hash.slice(1));
 const token=params.get('access_token');
 assert.ok(token,'Magic link did not issue a browser session');
 assert.equal((await api('/auth/v1/user',undefined,token,'GET')).email,email);
 console.log('PASS Mailpit genuine one-use magic link and verified GoTrue identity');
})().catch(error=>{const safeStatus=/^Auth endpoint \/[^ ]+ HTTP [0-9]{3}$/.test(String(error?.message))?String(error.message):'details suppressed';console.error('Local Auth smoke failed at '+authStage+': '+safeStatus);process.exitCode=1;});
