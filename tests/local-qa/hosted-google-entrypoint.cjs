/* Safe hosted Google OAuth entrypoint check. No test accounts or credentials. */
const assert=require('node:assert/strict');
const host='https://fkktmbffvwyhgcbppwtv.supabase.co';
const redirect='https://veganfarmhealth.github.io/health/auth-callback.html';
const authorize=new URL('/auth/v1/authorize',host);
authorize.searchParams.set('provider','google');
authorize.searchParams.set('redirect_to',redirect);
(async()=>{
 const signal=AbortSignal.timeout(15000);
 const response=await fetch(authorize,{redirect:'manual',signal});
 const location=response.headers.get('location');
 if(![302,303,307,308].includes(response.status)||!location){
  console.error('FAIL hosted Google OAuth start: HTTP '+response.status+
    ' (no redirect). No credentials or URL query logged.');
  process.exitCode=1;return;
 }
 const destination=new URL(location,host);
 const allowed=['accounts.google.com','www.google.com'];
 assert.ok(allowed.includes(destination.hostname),
   'Hosted provider returned an unexpected redirect host (no URL query logged)');
 const returnedTo=destination.searchParams.get('redirect_uri');
 assert.equal(returnedTo,host+'/auth/v1/callback',
   'Google authorization is not configured to return to this Supabase Auth project');
 assert.ok(destination.searchParams.get('client_id'),'Google client ID missing');
 assert.equal(destination.searchParams.get('response_type'),'code','Google OAuth response type incorrect');
 assert.ok(destination.searchParams.get('state'),'Google OAuth state missing');
 const scopes=(destination.searchParams.get('scope')||'').split(/\s+/);
 assert.ok(scopes.includes('email')||scopes.some(x=>x.endsWith('/userinfo.email')),
   'Google OAuth email permission missing');

 // Confirm only a provider authorization start. Never follow or log the OAuth URL.
 console.log('PASS hosted Google provider authorization start: HTTP '+response.status+
  ', Google redirect URI, OAuth code response, state, and email scope validated (no identifiers logged)');
 console.log('NOT VERIFIED: hosted Google identity consent, callback allowlist, token exchange, and browser session.');
})().catch(error=>{
 console.error('FAIL hosted Google entrypoint check: '+String(error?.name||'unknown').slice(0,40));
 process.exitCode=1;
});
