/* B09 authenticated Chromium: support Storage + professional verification, six widths. */
const assert=require("node:assert/strict"),{randomUUID}=require("node:crypto"),{execFileSync}=require("node:child_process");
const {chromium}=require("playwright"),{AxeBuilder}=require("@axe-core/playwright");
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const root="http://127.0.0.1:54321",site="http://127.0.0.1:4173",anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error("No hosted browser QA");
let count=0;const pass=(name,test)=>{assert.ok(test,name);count++;console.log("PASS B09 Chromium "+name)};
async function api(path,method="GET",body,token=anon){const r=await fetch(root+path,{method,headers:{apikey:anon,Authorization:"Bearer "+token,Prefer:"return=representation",...(body===undefined?{}:{"Content-Type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)})});let data;try{data=await r.json()}catch{}return{ok:r.ok,data,status:r.status}}
async function person(label){const email="qa-b09-chromium-"+label+"-"+randomUUID()+"@example.invalid",password=randomUUID()+randomUUID();const a=await api("/auth/v1/admin/users","POST",{email,password,email_confirm:true},service);assert.ok(a.ok&&a.data?.id);const b=await api("/auth/v1/token?grant_type=password","POST",{email,password});assert.ok(b.ok&&b.data?.access_token);return{id:a.data.id,email,password,token:b.data.access_token,session:b.data}}
async function visit(browser,who,path,width=390){
 const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:"reduce",acceptDownloads:true});
 await grantLoopbackAccess(ctx,site);
 await ctx.route("https://fkktmbffvwyhgcbppwtv.supabase.co/**",r=>r.abort());
 await ctx.route("**/*",async route=>{
  const u=new URL(route.request().url());if(u.origin!==site||!u.pathname.endsWith(".html"))return route.continue();
  const response=await route.fetch(),body=(await response.text()).replaceAll("https://fkktmbffvwyhgcbppwtv.supabase.co",root).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:"text/html"});
 });
 const page=await ctx.newPage();
 await page.goto(site+"/emergency.html",{waitUntil:"domcontentloaded"});
 await page.evaluate(async({root,anon,email,password,id})=>{
  const{createClient}=await import("https://esm.sh/@supabase/supabase-js@2.121.0");
  const db=createClient(root,anon);
  const login=await db.auth.signInWithPassword({email,password});
  if(login.error||!login.data.session)throw Error('Genuine browser sign-in failed: '+(login.error?.code||login.error?.name||'no-session'));
  const identity=await db.auth.getUser();
  if(identity.error||identity.data.user?.id!==id)throw Error('Local browser identity verification failed');
 },{root,anon,email:who.email,password:who.password,id:who.id});
 await page.goto(site+"/"+path,{waitUntil:"domcontentloaded"});return{ctx,page};
}
async function widths(p,name){for(const width of [320,360,390,430,768,1440]){
 await p.setViewportSize({width,height:900});
 pass(name+" no horizontal overflow at "+width,
  await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
}}
(async()=>{
 const [owner,senior,applicant,outsider]=await Promise.all(["owner","senior","applicant","outsider"].map(person));
 assert.ok((await api("/rest/v1/admin_users","POST",{user_id:senior.id},service)).ok);
 execFileSync("psql",["-X","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-p","54322","-U","postgres","-d","postgres",
 "-c","insert into health_private.senior_account_enforcers(user_id) values ('"+senior.id+"')"],{env:{...process.env,PGPASSWORD:"postgres"}});
 const browser=await chromium.launch();
 try{
  const customer=await visit(browser,owner,"support.html");
  try{
   const p=customer.page;await p.locator("#workspace").waitFor({state:"visible",timeout:30000});
   await p.locator("#subject").fill("Synthetic B09 attachment browser case");
   await p.locator("#description").fill("Synthetic private support file upload through genuine GoTrue and Edge Storage.");
   await p.locator("#submit").click();await p.locator("#tickets article").first().waitFor({timeout:30000});
   await p.getByRole("button",{name:"Open conversation"}).first().click();
   await p.locator("#attachmentArea input[type=file]").waitFor({state:"visible",timeout:30000});
   const pdf=Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n");
   await p.locator("#attachmentArea input[type=file]").setInputFiles({name:"synthetic-proof.pdf",mimeType:"application/pdf",buffer:pdf});
   await p.locator("#attachmentArea button[type=submit]").click();
   await p.getByText("synthetic-proof.pdf",{exact:true}).waitFor({timeout:30000});
   pass("customer uploads actual private PDF via trusted Edge endpoint",await p.locator("#attachmentArea li").count()===1);
   pass("pending safety screening cannot be downloaded",await p.locator("#attachmentArea").getByText("Download disabled until independent safety clearance.").count()===1);
   await widths(p,"Support attachment");
   const a11y=await new AxeBuilder({page:p}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
   pass("Support attachment screen WCAG A/AA axe scan",a11y.violations.length===0);
  }finally{await customer.ctx.close()}
  const admin=await visit(browser,senior,"admin-support.html");
  try{
   const p=admin.page;await p.locator("#workspace").waitFor({state:"visible",timeout:30000});
   await p.locator("#results article button").first().click();
   await p.locator("#attachmentArea li").first().waitFor({state:"visible",timeout:30000});
   pass("authorized senior admin sees customer private quarantine history",
     (await p.locator("#attachmentArea").innerText()).includes("synthetic-proof.pdf"));
   await widths(p,"Support administrator");
  }finally{await admin.ctx.close()}
  const request=await visit(browser,applicant,"professional-onboarding.html");
  let id;
  try{
   const p=request.page;await p.locator("#workspace").waitFor({state:"visible",timeout:30000});
   await p.locator("#name").fill("Synthetic Browser Veterinarian");
   await p.locator("#registration").fill("B09-"+randomUUID());
   await p.locator("#authority").fill("Synthetic QA Council");
   await p.locator("#clinicName").fill("Synthetic B09 Clinic");
   await p.locator("#city").fill("Mumbai");await p.locator("#state").fill("Maharashtra");await p.locator("#pin").fill("400001");
   await p.locator("#submit").click();
   await p.locator("#history [data-verification-stage=identity]").first().waitFor({timeout:30000});
   pass("professional submission displays four server-backed verification stages",
    await p.locator("#history [data-verification-stage]").count()===4);
   const app=await api("/rest/v1/professional_onboarding_applications?select=id&applicant_id=eq."+applicant.id,"GET",undefined,service);
   assert.ok(app.ok&&app.data.length===1);id=app.data[0].id;
   await widths(p,"Professional applicant");
  }finally{await request.ctx.close()}
  const reviewer=await visit(browser,senior,"admin-professional-applications.html");
  try{
   const p=reviewer.page;await p.locator("#workspace").waitFor({state:"visible",timeout:30000});
   const row=p.locator("#requests article").filter({hasText:applicant.id}).first().locator("[data-verification-stage=identity]");
   await row.waitFor({state:"visible",timeout:30000});
   await row.locator("select").selectOption("needs_evidence");
   await row.locator("textarea").fill("Provide independent private evidence of identity for this synthetic QA case.");
   p.once("dialog",d=>d.accept());
   await row.locator("button[type=submit]").click();
   await p.getByText("Current review status: needs evidence",{exact:false}).first().waitFor({timeout:30000});
   pass("admin persisted audited needs-evidence decision in Chromium",true);
   await widths(p,"Professional reviewer");
  }finally{await reviewer.ctx.close()}
  const status=await api("/rest/v1/rpc/my_professional_verification_stages","POST",{p_application:id},applicant.token);
  pass("reviewer browser change visible to applicant's genuine JWT",
   status.ok&&status.data.find(x=>x.stage==="identity").state==="needs_evidence");
  const nonadmin=await visit(browser,outsider,"admin-professional-applications.html");
  try{await nonadmin.page.getByText("Platform administrator access required.",{exact:false}).waitFor({timeout:30000});
   pass("ordinary customer denied independent professional review controls",await nonadmin.page.locator("#workspace").isHidden());
  }finally{await nonadmin.ctx.close()}
 }finally{await browser.close()}
 console.log("B09 INTEGRATED CHROMIUM "+count+" PASS genuine Auth/Storage/stages");
})().catch(err=>{console.error("FAIL B09 browser "+String(err.stack||err));process.exitCode=1});
