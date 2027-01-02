/* Cross-feature regression: true page + real local Auth + professional role checks.
 * This is not proof of completing the full customer-to-reception journey.
 * Does not contact the hosted production Supabase project. */
const assert=require("node:assert/strict"),{randomUUID}=require("node:crypto"),{chromium}=require("playwright");
const grantLoopbackAccess=require("./grant-loopback-access.cjs");
const origin="http://127.0.0.1:4173",api="http://127.0.0.1:54321";
const anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,"Local Supabase keys required");
async function request(path,method="GET",body,token=anon){
 const r=await fetch(api+path,{method,headers:{apikey:anon,Authorization:"Bearer "+token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let data;try{data=await r.json()}catch{data=null}return{ok:r.ok,status:r.status,data};
}
(async()=>{
 const email="crossfeature-"+randomUUID()+"@example.invalid",password=randomUUID()+randomUUID();
 let u=await request("/auth/v1/admin/users","POST",{email,password,email_confirm:true},service);
 assert.ok(u.ok,"Synthetic user created only in disposable local Auth");
 let s=await request("/auth/v1/token?grant_type=password","POST",{email,password});
 assert.ok(s.ok&&s.data?.access_token,"Real local JWT issued");
 const token=s.data.access_token,customerId=u.data.id;
 const verification=await request("/auth/v1/user","GET",undefined,token);
 assert.ok(verification.ok&&verification.data?.id===customerId,"Supabase Auth verified genuine synthetic JWT");
 const b=await chromium.launch({headless:true});
 try{
  for(const viewport of [{width:390,height:844},{width:768,height:1024},{width:1440,height:900}]){
   const context=await b.newContext({viewport});
   await grantLoopbackAccess(context,origin);
   const page=await context.newPage();
   // Avoid production calls: point every actual hosted Supabase endpoint to isolated local Auth.
   let productionCalls=0;
   await context.route("https://fkktmbffvwyhgcbppwtv.supabase.co/**",route=>{productionCalls++;return route.abort()});
   await context.route("**/*",async route=>{
     const url=new URL(route.request().url());
     if(url.origin!==origin||!(/\.html$/.test(url.pathname)||/\.js$/.test(url.pathname)))return route.continue();
     const response=await route.fetch();
     const body=(await response.text()).replaceAll("https://fkktmbffvwyhgcbppwtv.supabase.co",api)
       .replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
     return route.fulfill({response,body,contentType:url.pathname.endsWith(".js")?"application/javascript":"text/html"});
   });
   await page.goto(origin+"/emergency.html",{waitUntil:"domcontentloaded"});
   assert.ok((await page.locator("body").innerText()).length>100,"Emergency guidance is public");
   await page.goto(origin+"/account.html",{waitUntil:"domcontentloaded"});
   // Use genuine browser password authentication; verify identity with GoTrue, never inject a session.
   await page.evaluate(async({email,password,anon,customerId})=>{
      const {createClient}=await import("https://esm.sh/@supabase/supabase-js@2.121.0");
      const c=createClient("http://127.0.0.1:54321",anon);
      const login=await c.auth.signInWithPassword({email,password});
      if(login.error||!login.data.session)throw Error("Genuine local browser sign-in failed: "+(login.error?.code||login.error?.name||"no-session"));
      const identity=await c.auth.getUser();
      if(identity.error||identity.data.user?.id!==customerId)throw Error("Genuine local browser identity check failed");
   },{email,password,anon,customerId});
   await page.reload({waitUntil:"domcontentloaded"});
   await page.locator("#account").waitFor({state:"visible",timeout:35000});
   const accountText=await page.locator("body").innerText();
   assert.ok(accountText.includes("My appointments")&&accountText.includes("Animal Health IDs"),"Customer account combines privacy, appointments and IDs");
   await page.goto(origin+"/pro.html",{waitUntil:"domcontentloaded"});
   await page.locator("#denied").waitFor({state:"visible",timeout:35000});
   assert.equal(await page.locator("#portal").isVisible(),false,"Customer cannot access professional portal");
   await page.goto(origin+"/health-guide.html",{waitUntil:"domcontentloaded"});
   await page.waitForFunction(()=>document.documentElement.classList.contains("customer-ready")&&document.getElementById("submit")?.disabled===false,null,{timeout:35000});
   assert.ok(await page.locator("#guidedStart").isVisible(),"Authenticated customer has multilingual guided intake");
   assert.ok(await page.locator("#voiceStart").count(),"Voice input control remains available");
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2);
   assert.equal(overflow,false,"No horizontal overflow in health assistant viewport");
   assert.equal(productionCalls,0,"No production Supabase calls");
   console.log("PASS crossfeature viewport "+viewport.width+": public emergency + authenticated account + professional denial + intake");
   await context.close();
  }
 }finally{await b.close()}
 console.log("CROSS-FEATURE AUTHENTICATED 3 VIEWPORTS PASSED");
})().catch(e=>{console.error("FAIL cross-feature "+e.message);process.exitCode=1});
