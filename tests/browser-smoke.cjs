const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
 const browser = await chromium.launch({headless:true});
 try {
 for(const viewport of [{width:1440,height:900},{width:768,height:1024},{width:390,height:844}]){
  const page=await browser.newPage({viewport});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const response=await page.goto('https://veganfarmhealth.github.io/health/pro.html',{waitUntil:'networkidle',timeout:45000});
  assert.ok(response && response.ok(),'Professional page HTTP failure');
  await page.locator('body').waitFor({state:'visible'});
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('#portal').isVisible(),false,'Anonymous professional portal exposed');
  assert.equal(await page.locator('#adminEmpty').isVisible(),false,'Anonymous admin screen exposed');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Horizontal overflow');
  assert.deepEqual(errors,[],'Uncaught browser errors');
  console.log('PASS anonymous professional gate '+viewport.width+'x'+viewport.height);
  await page.close();
 }
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
