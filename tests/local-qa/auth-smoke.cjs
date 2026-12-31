// C-20: real browser-owned PKCE verifier; local Supabase API traffic is proxied only inside disposable QA.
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
(async()=>{
 const password=randomUUID()+randomUUID();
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
  const email='mail-'+randomUUID()+'@example.com';
  const browser=await chromium.launch();
  try{
   const page=await browser.newPage();
   await page.route('**/*',async route=>{
    const target=new URL(route.request().url());
    if(target.origin==='http://127.0.0.1:4173' && target.pathname.endsWith('.html')){
     const response=await route.fetch();
     const html=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,key);
     await route.fulfill({response,body:html});return;
    }
    if(target.origin!==base){await route.continue();return;}
    const request=route.request(),headers=request.headers(),forward={};
    for(const name of ['apikey','authorization','content-type','accept','x-client-info',
     'x-supabase-api-version','prefer','access-control-request-method','access-control-request-headers']){
     if(headers[name])forward[name]=headers[name];
    }
    const method=request.method();
    const body=['GET','HEAD','OPTIONS'].includes(method)?undefined:request.postDataBuffer()||undefined;
    const upstream=await fetch(target.toString(),{method,headers:forward,body,redirect:'manual'});
    const responseHeaders={};
    for(const [name,value] of upstream.headers.entries()){
     if(!['connection','content-length','transfer-encoding','content-encoding','keep-alive'].includes(name))
      responseHeaders[name]=value;
    }
    const responseBody=Buffer.from(await upstream.arrayBuffer());
    console.log('LOCAL AUTH BROWSER PROXY '+method+' '+target.pathname+' '+upstream.status);
    await route.fulfill({status:upstream.status,headers:responseHeaders,body:responseBody});
   });
   await page.goto('http://127.0.0.1:4173/tests/local-qa/auth-smoke-browser.html',{waitUntil:'domcontentloaded'});
   const otp=await page.evaluate(async({root,anon,email})=>{
    const{createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
    const client=createClient(root,anon,{auth:{flowType:'pkce'}});
    const{data,error}=await client.auth.signInWithOtp({
     email,options:{emailRedirectTo:'http://127.0.0.1:4173/auth-callback.html'}
    });
    if(error)throw Error('Browser OTP request failed: '+error.message);
    return !!data;
   },{root:base,anon:key,email});
   assert.ok(otp,'Browser did not request a magic link');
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

  await page.goto(link,{waitUntil:'domcontentloaded'});
  // The real callback exchanges the one-time PKCE code and redirects into
  // the authenticated professional dashboard. Verify the persisted browser
  // session there rather than assuming implicit-flow hash tokens.
  await page.waitForURL(url=>url.pathname.endsWith('/pro.html'),{timeout:20000});
  const browserSession=await page.evaluate(async({root,anon})=>{
   const{createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
   const client=createClient(root,anon);
   const{data,error}=await client.auth.getSession();
   if(error||!data.session?.access_token)throw Error('Callback did not persist an authenticated browser session');
   return{access_token:data.session.access_token,email:data.session.user?.email};
  },{root:base,anon:key});
  assert.equal(browserSession.email,email,'Magic-link callback browser identity');
  assert.equal((await api('/auth/v1/user',undefined,browserSession.access_token,'GET')).email,email);
  console.log('PASS Mailpit genuine PKCE magic-link browser callback, persisted session and Auth identity');
 }finally{await browser.close();}
})().catch(error=>{const safe=String(error?.message||error).replace(/(access_token|refresh_token|token|key|secret)[=: ]+[^\s,]+/ig,'$1=[REDACTED]').slice(0,500);console.error('Local Auth smoke failed: '+safe);process.exitCode=1;});
