const {chromium}=require('playwright');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({headless:true});try{
for(const width of [320,390,768,1440]){
 const ctx=await browser.newContext({viewport:{width,height:900},javaScriptEnabled:false});
 const page=await ctx.newPage();
 for(const path of ['','emergency.html','healthcare-network.html','pricing.html']){
 const r=await page.goto('http://127.0.0.1:8765/'+path);assert.equal(r.status(),200);
 assert(await page.locator('h1').first().isVisible(),path+' heading');
 assert(await page.locator('body').isVisible(),path+' body');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),path+' overflow '+width);
 }
 await ctx.close();
}
const ctx=await browser.newContext();await ctx.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:8765/')?r.continue():r.abort());
const page=await ctx.newPage();await page.goto('http://127.0.0.1:8765/');await page.waitForTimeout(500);assert.equal(new URL(page.url()).pathname,'/');assert(await page.locator('h1').isVisible());await ctx.close();
console.log('SEO browser checks passed: 16 no-JS public page renders plus JS guest homepage');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
