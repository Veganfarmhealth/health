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
 await api('/auth/v1/otp?redirect_to='+encodeURIComponent('http://127.0.0.1:4173/auth-callback.html'),{email,create_user:true});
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
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage();
  // Chromium in the hosted runner cannot always open the local Supabase gateway
  // directly, although Node can reach it. Proxy only the genuine magic-link
  // verification request through Playwright's API request context, preserving
  // the actual 302 response and browser redirect/token-fragment processing.
  await page.route('**/*',async route=>{
   const target=new URL(route.request().url());
   if(target.pathname!=='/auth/v1/verify'){await route.continue();return;}
   // Node's local network namespace can reach Supabase even when headless
   // Chromium cannot open the Docker-published gateway directly. Proxy the
   // real one-time verification response, including its 302 Location, then
   // let Chromium follow the redirect to the disposable callback page.
   const upstream=await fetch(target.toString(),{redirect:'manual'});
   const headers={};
   for(const name of ['location','content-type','cache-control']){
    const value=upstream.headers.get(name);if(value)headers[name]=value;
   }
   const body=Buffer.from(await upstream.arrayBuffer());
   console.log('MAGIC LINK VERIFY PROXY STATUS '+upstream.status);
   await route.fulfill({status:upstream.status,headers,body});
  });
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
  },{root,anon});
  assert.equal(browserSession.email,email,'Magic-link callback browser identity');
  assert.equal((await api('/auth/v1/user','GET',undefined,browserSession.access_token)).email,email);
  console.log('PASS Mailpit genuine PKCE magic-link browser callback, persisted session and Auth identity');
 }finally{await browser.close();}
})().catch(error=>{const safe=String(error?.message||error).replace(/(access_token|refresh_token|token|key|secret)[=: ]+[^\s,]+/ig,'$1=[REDACTED]').slice(0,500);console.error('Local Auth smoke failed: '+safe);process.exitCode=1;});
