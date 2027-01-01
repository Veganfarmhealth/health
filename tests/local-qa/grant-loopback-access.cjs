// Explicitly grant only the disposable test origin access to its loopback Supabase API.
// Chromium 142+ gates local/loopback requests behind Local Network Access permission.
// This preserves browser security; it does not disable CORS or alter production origins.
module.exports=async function grantLoopbackAccess(context,origin='http://127.0.0.1:4173'){
 const browser=context.browser();
 if(!browser||browser.browserType().name()!=='chromium')return;
 await context.grantPermissions(['local-network-access'],{origin});
};
