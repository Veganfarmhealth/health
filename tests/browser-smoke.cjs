const { chromium, firefox, webkit } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
 for (const [engine, type] of Object.entries({chromium, firefox, webkit})) {
 const browser = await type.launch({headless:true});
 try {
 for(const viewport of [{width:1440,height:900},{width:768,height:1024},...[320,360,375,390,414,430].map(width=>({width,height:844}))]){
  const page=await browser.newPage({viewport});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const response=await page.goto('http://127.0.0.1:4173/pro.html',{waitUntil:'networkidle',timeout:45000});
  assert.ok(response && response.ok(),'Professional page HTTP failure');
  await page.locator('body').waitFor({state:'visible'});
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('#portal').isVisible(),false,'Anonymous professional portal exposed');
  assert.equal(await page.locator('#adminEmpty').isVisible(),false,'Anonymous admin screen exposed');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Horizontal overflow');
  assert.deepEqual(errors,[],'Uncaught browser errors');
  console.log('PASS '+engine+' anonymous professional gate '+viewport.width+'x'+viewport.height);
  await page.close();
 }
 } finally {await browser.close();}
 }
})().catch(e=>{console.error(e);process.exitCode=1});
