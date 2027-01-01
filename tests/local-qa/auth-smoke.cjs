const grantLoopbackAccess=require('./grant-loopback-access.cjs');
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
 const context=await browser.newContext({serviceWorkers:'block'});
  try{
   const page=await context.newPage();
 await grantLoopbackAccess(context,'http://127.0.0.1:4173');
   const otpNetwork={failed:[],requests:[],responses:[],console:[],preflight:null};
   page.on('request',request=>{const u=new URL(request.url());if(u.origin===base&&u.pathname.startsWith('/auth/v1/')){const h=request.headers();otpNetwork.requests.push({method:request.method(),path:u.pathname,origin:h.origin||null,contentType:h['content-type']||null,requestedHeaders:h['access-control-request-headers']||null});}});
   page.on('requestfailed',request=>{const u=new URL(request.url());if(u.origin===base)otpNetwork.failed.push({method:request.method(),path:u.pathname,error:request.failure()?.errorText||'unknown'});});
   page.on('response',response=>{const u=new URL(response.url());if(u.origin===base&&u.pathname.startsWith('/auth/v1/')){const h=response.headers();otpNetwork.responses.push({status:response.status(),path:u.pathname,allowOrigin:h['access-control-allow-origin']||null,allowMethods:h['access-control-allow-methods']||null,allowHeaders:h['access-control-allow-headers']||null});}});
   page.on('console',message=>{const s=message.text();if(/CORS|Failed to fetch|Access to fetch|ERR_FAILED/i.test(s))otpNetwork.console.push(s.slice(0,400));});
   page.on('request',request=>{const u=new URL(request.url());if(u.pathname.endsWith('/auth-callback.html'))console.log('PKCE callback navigation target '+JSON.stringify({origin:u.origin,path:u.pathname}));});
   try{const r=await fetch(base+'/auth/v1/otp',{method:'OPTIONS',headers:{Origin:'http://127.0.0.1:4173','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'apikey,authorization,content-type,x-client-info'}});otpNetwork.preflight={status:r.status,allowOrigin:r.headers.get('access-control-allow-origin'),allowMethods:r.headers.get('access-control-allow-methods'),allowHeaders:r.headers.get('access-control-allow-headers')};}catch(error){otpNetwork.preflight={error:String(error?.message||error).slice(0,200)};}
   await context.route('**/*',async route=>{
    const routeUrl=new URL(route.request().url());
    if(routeUrl.pathname==='/auth-callback.html')console.log('AUTH CALLBACK TEST ROUTE HIT '+JSON.stringify({origin:routeUrl.origin,path:routeUrl.pathname}));
    const target=new URL(route.request().url());
    if(target.origin==='http://127.0.0.1:4173' && target.pathname.endsWith('.html')){
     const response=await route.fetch();
     const html=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,key);
     if(target.pathname==='/auth-callback.html')console.log('AUTH CALLBACK TEST ROUTE REWRITE '+JSON.stringify({localEndpointPresent:html.includes(base),productionEndpointPresent:html.includes('https://fkktmbffvwyhgcbppwtv.supabase.co'),localPublishableKeyPresent:html.includes(key)}));
     await route.fulfill({response,body:html});return;
    }
    // Let the browser follow genuine GoTrue redirects and handle CORS itself.
    // Never replay a one-time verification URL through a manual proxy.
    if(target.hostname==='fkktmbffvwyhgcbppwtv.supabase.co')return route.abort();
    return route.continue();
   });
   await page.goto('http://127.0.0.1:4173/tests/local-qa/auth-smoke-browser.html',{waitUntil:'domcontentloaded'});
   const otp=await page.evaluate(async({root,anon,email})=>{
    try {
     const{createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
     const client=createClient(root,anon,{auth:{flowType:'pkce',experimental:{appendPkceFlowIdToRedirects:true}}});
     const{data,error}=await client.auth.signInWithOtp({
      email,options:{emailRedirectTo:'http://127.0.0.1:4173/auth-callback.html'}
     });
     if(error)return {failure:'GoTrue returned '+String(error.status||'no-status')+' '+error.name+': '+error.message};
     const verifierKeys=Object.keys(localStorage).filter(name=>name.endsWith('-code-verifier'));
     const verifierKey=verifierKeys.find(name=>name.endsWith('-auth-token-code-verifier'));
     const flowIds=verifierKeys.map(name=>name.match(/-flow-([A-Za-z0-9_-]{8,64})-code-verifier$/)?.[1]).filter(Boolean);
     return {requested:!!data,verifierPresent:!!verifierKey,verifierKey:verifierKey||null,flowIds};
    } catch(error) { return {failure:String(error?.name||'Error')+': '+String(error?.message||error).slice(0,240)}; }
   },{root:base,anon:key,email});
   if(otp.failure)console.error('PKCE OTP BROWSER DIAGNOSTIC '+JSON.stringify({failure:otp.failure,network:otpNetwork}));
   assert.ok(otp.requested,'Browser did not request a magic link');
   assert.ok(otp.verifierPresent,'PKCE verifier was not persisted before opening the one-time magic link');
   console.log('PASS browser PKCE verifier persisted before Mailpit navigation: '+otp.verifierKey);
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
   const redirectTo=new URL(link).searchParams.get('redirect_to');
   assert.ok(redirectTo,'Mailpit link must preserve the configured callback URL');
   const callbackTarget=new URL(redirectTo);
   console.log('PKCE Mailpit callback destination '+JSON.stringify({origin:callbackTarget.origin,path:callbackTarget.pathname}));
   const redirectFlowId=new URL(redirectTo).searchParams.get('sb_flow_id');
   assert.ok(redirectFlowId,'PKCE callback URL must carry the originating flow id');
   assert.ok(otp.flowIds.includes(redirectFlowId),'Mailpit redirect flow id must match the stored browser verifier slot');
   console.log('PASS Mailpit redirect flow id matches browser verifier '+JSON.stringify({redirectFlowId,storedFlowIds:otp.flowIds}));

  await page.goto(link,{waitUntil:'domcontentloaded'});
  // The real callback exchanges the one-time PKCE code and redirects into
  // the authenticated professional dashboard. Verify the persisted browser
  // session there rather than assuming implicit-flow hash tokens.
  try {
   await page.waitForURL(url=>url.pathname.endsWith('/pro.html'),{timeout:20000});
  } catch(error) {
   const state=await page.evaluate(()=>({path:location.pathname,callbackOrigin:location.origin,callbackCodePresent:document.documentElement.dataset.authCallbackCodePresent==='true',callbackFlowId:document.documentElement.dataset.authCallbackFlowId||null,flowIdSource:document.documentElement.dataset.authFlowIdSource||null,storedFlowIds:(document.documentElement.dataset.authStoredFlowIds||'').split(',').filter(Boolean),callbackEndpointHost:document.documentElement.dataset.authCallbackEndpointHost||null,callbackStorageKey:document.documentElement.dataset.authCallbackStorageKey||null,verifierSlotPresent:document.documentElement.dataset.authVerifierSlotPresent||null,verifierSlotType:document.documentElement.dataset.authVerifierSlotType||null,verifierSlotLength:document.documentElement.dataset.authVerifierSlotLength||null,flowIndexContains:document.documentElement.dataset.authVerifierFlowIndexContains||null,hasError:new URLSearchParams(location.search).has('error'),stage:document.documentElement.dataset.authStage||null,failure:document.documentElement.dataset.authFailureCode||null,verifierPresent:Object.keys(localStorage).some(name=>name.endsWith('-auth-token-code-verifier')),storageKeys:Object.keys(localStorage).filter(name=>name.startsWith('sb-'))})).catch(()=>({pageUnavailable:true}));
   console.error('AUTH CALLBACK SAFE DIAGNOSTIC '+JSON.stringify(state));
   throw error;
  }
  const browserSession=await page.evaluate(async({root,anon})=>{
   const{createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
   const client=createClient(root,anon);
   const{data,error}=await client.auth.getSession();
   if(error||!data.session?.access_token)throw Error('Callback did not persist an authenticated browser session');
   return{access_token:data.session.access_token,email:data.session.user?.email};
  },{root:base,anon:key});
  assert.equal(browserSession.email,email,'Magic-link callback browser identity');
  assert.equal((await api('/auth/v1/user',undefined,browserSession.access_token,'GET')).email,email);
  console.log('PASS Mailpit genuine PKCE magic-link browser callback, persisted session and Auth identity');
 }finally{await context.close();await browser.close();}
})().catch(error=>{const safe=String(error?.message||error).replace(/(access_token|refresh_token|token|key|secret)[=: ]+[^\s,]+/ig,'$1=[REDACTED]').slice(0,500);console.error('Local Auth smoke failed: '+safe);process.exitCode=1;});
