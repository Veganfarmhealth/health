// Grant only the disposable loopback test origin, and only on Chromium versions
// implementing Local Network Access. Older Chromium does not require this grant.
module.exports=async function grantLoopbackAccess(context,origin='http://127.0.0.1:4173'){
 const browser=context.browser();
 if(!browser||browser.browserType().name()!=='chromium')return;
 if(origin!=='http://127.0.0.1:4173')throw Error('Unexpected QA permission origin');
 const major=Number(browser.version().split('.')[0]);
 if(!Number.isInteger(major)||major<1)throw Error('Unknown Chromium version');
 console.log('QA Chromium '+browser.version()+' / Playwright '+require('playwright/package.json').version);
 if(major<142)return;
 await context.grantPermissions(['local-network-access'],{origin});
};
