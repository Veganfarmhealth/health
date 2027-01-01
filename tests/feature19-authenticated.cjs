const grantLoopbackAccess=require('./local-qa/grant-loopback-access.cjs');
/* Feature 19 full-script smoke with real, isolated Supabase Auth. Production calls are denied. */
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
const auth='http://127.0.0.1:54321',app='http://127.0.0.1:4173';
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Isolated Supabase credentials missing');
let count=0,productionRequests=0;
function pass(label,condition){assert.ok(condition,label);count++;console.log('PASS feature19 authenticated '+label)}
async function request(path,body,privileged=false){
 const key=privileged?service:anon;
 const response=await fetch(auth+path,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
 if(!response.ok)throw Error('Local Auth fixture HTTP '+response.status+' '+path.split('?')[0]);
 return response.json();
}
async function main(){
 const email='vf-premium-'+randomUUID()+'@example.com',password=randomUUID()+randomUUID();
 const user=await request('/auth/v1/admin/users',{email,password,email_confirm:true},true);
 const session=await request('/auth/v1/token?grant_type=password',{email,password});
 pass('genuine isolated customer identity',Boolean(user.id&&session.access_token&&session.refresh_token));
 const check=await fetch(auth+'/auth/v1/user',{headers:{apikey:anon,Authorization:'Bearer '+session.access_token}});
 pass('session verified by local GoTrue',(await check.json()).id===user.id&&check.ok);
 const browser=await chromium.launch({headless:true});
 try{
  const sizes=[{width:1440,height:900},{width:768,height:1024},{width:390,height:844}];
  for(const size of sizes){
   const context=await browser.newContext({viewport:size,reducedMotion:'reduce'});
 await grantLoopbackAccess(const context=await browser.newContext({viewport:size,reducedMotion:'reduce'});,'http://127.0.0.1:4173');
   await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>{productionRequests++;return route.abort()});
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==app||!(/\.html$/.test(u.pathname)||/\.js$/.test(u.pathname)))return route.continue();
    const response=await route.fetch();
    const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',auth)
      .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
    return route.fulfill({response,body,contentType:/\.js$/.test(u.pathname)?'application/javascript':'text/html'});
   });
   const page=await context.newPage();
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   try{
    const publicResponse=await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
    pass('public emergency remains accessible '+size.width,publicResponse?.ok()&&await page.locator('body').isVisible());
    await page.evaluate(async({auth,anon,session})=>{
      const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
      const client=createClient(auth,anon);
      const result=await client.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
      if(result.error||!result.data.session)throw Error('Local genuine Auth persistence failed');
    },{auth,anon,session:{access_token:session.access_token,refresh_token:session.refresh_token}});
    await page.goto(app+'/index.html',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>document.documentElement.classList.contains('customer-ready'),{timeout:30000});
    pass('customer can access real homepage '+size.width,await page.locator('.hero h1').isVisible());
    pass('premium CSS present with application scripts '+size.width,await page.evaluate(()=>Array.from(document.styleSheets).some(s=>s.href?.endsWith('/assets/feature19-site.css'))));
    pass('customer homepage stays within viewport '+size.width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
    await page.goto(app+'/doctor.html',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>document.documentElement.classList.contains('customer-ready'),{timeout:30000});
    await page.waitForFunction(()=>document.getElementById('status')?.textContent?.includes('Select a doctor'),{timeout:20000});
    pass('authenticated doctor profile loads without ID '+size.width,await page.locator('#status').isVisible());
    await page.goto(app+'/health-guide.html',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>document.documentElement.classList.contains('customer-ready')&&!document.getElementById('submit').disabled,{timeout:30000});
    pass('authenticated health intake is actionable '+size.width,await page.locator('#symptoms').isVisible());
    await page.goto(app+'/pro.html',{waitUntil:'domcontentloaded'});
    await page.locator('#denied').waitFor({state:'visible',timeout:35000});
    pass('customer denied professional portal '+size.width,!(await page.locator('#portal').isVisible()));
    pass('premium auth browser no horizontal overflow '+size.width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
    pass('premium auth browser no uncaught JS errors '+size.width,errors.length===0);
   }finally{await context.close()}
  }
  pass('no production Supabase calls',productionRequests===0);
  console.log('FEATURE19 GENUINE AUTH BROWSER TOTAL '+count+' PASSED; local isolated users only');
 }finally{await browser.close()}
}
main().catch(e=>{console.error('FAIL Feature19 genuine local Auth QA '+String(e?.message||e).replace(/[A-Za-z0-9_-]{36,}/g,'[REDACTED]'));process.exitCode=1});
