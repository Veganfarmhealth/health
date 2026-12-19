// Simulation-only frontend checks: do not interpret as authenticated RLS tests.
const {chromium}=require('playwright'), assert=require('node:assert/strict');
const BASE='https://veganfarmhealth.github.io/health/', KEY='sb-fkktmbffvwyhgcbppwtv-auth-token', CLINIC='00000000-600b-4000-8000-000000000011';
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
async function open(browser,role,hasClinic=true){
 const context=await browser.newContext(),page=await context.newPage();
 const user={id:'00000000-600b-4000-8000-00000000000'+({admin:1,customer:2,veterinarian:3,receptionist:4}[role]),aud:'authenticated',role:'authenticated',email:'qa-'+role+'@example.invalid',app_metadata:{provider:'email'},user_metadata:{},created_at:new Date().toISOString()};
 const exp=Math.floor(Date.now()/1000)+3600,token=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,role:'authenticated',aud:'authenticated',exp,iat:exp-30})+'.mock-not-cryptographically-valid';
 const session={user,access_token:token,refresh_token:'mock',token_type:'bearer',expires_at:exp,expires_in:3600};
 const state={assigned:['veterinarian','receptionist'].includes(role),prefs:null,reads:new Set()};
 await page.addInitScript(({key,session})=>{if(!sessionStorage.getItem('__vfqa_seeded')){localStorage.setItem(key,JSON.stringify(session));sessionStorage.setItem('__vfqa_seeded','1');}},{key:KEY,session});
 await page.route('**/auth/v1/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/user'))return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(user)});
  if(path.endsWith('/logout'))return route.fulfill({status:204,body:''});
  return route.fulfill({status:401,contentType:'application/json',body:'{}'});
 });
 await page.route('**/rest/v1/**',route=>{
  const req=route.request(),url=new URL(req.url()),resource=url.pathname.split('/').pop(),verb=req.method();
  let data=[];
  if(resource==='check_health_admin')data=role==='admin';
  else if(resource==='vetnow_staff')data=state.assigned?[{clinic_id:CLINIC,professional_role:role}]:[];
  else if(resource==='clinics')data=hasClinic?[{id:CLINIC,name:'Mock clinic'}]:[];
  else if(resource==='professional_preferences'){
   if(verb!=='GET')state.prefs=JSON.parse(req.postData()||'{}');
   data=state.prefs?[state.prefs]:[];
  }else if(resource==='professional_notification_feed')data=[
   {event_key:'a-1',category:'Appointments',detail:'Mock visit',event_at:new Date().toISOString()},
   {event_key:'p-1',category:'Pricing',detail:'Mock price',event_at:new Date().toISOString()}];
  else if(resource==='professional_notification_reads'){
   if(verb==='GET')data=[...state.reads].map(event_key=>({event_key}));
   if(verb==='POST'){let event_key=JSON.parse(req.postData()).event_key;state.reads.add(event_key);data=[{event_key}];}
   if(verb==='DELETE'){let event_key=url.searchParams.get('event_key').replace(/^eq\./,'');state.reads.delete(event_key);data=[{event_key}];}
  }
  if((req.headers().accept||'').includes('application/vnd.pgrst.object+json'))data=Array.isArray(data)?data[0]||null:data;
  return route.fulfill({status:200,contentType:'application/json',headers:{'content-range':'0-0/0'},body:JSON.stringify(data)});
 });
 return {page,context,state};
}
async function test(browser,role,fn,hasClinic=true){
 const {page,context,state}=await open(browser,role,hasClinic);
 try{await fn(page,state);console.log('PASS mocked frontend '+role+' '+(hasClinic?'assigned view':'empty admin'));}
 finally{await context.close();}
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  await test(browser,'admin',async p=>{
   await p.goto(BASE+'pro.html');await p.locator('#adminEmpty').waitFor({state:'visible'});
   assert.equal(await p.locator('#portal').isVisible(),false);
   await p.locator('#emptyLogout').click();await p.locator('#gate').waitFor({state:'visible'});
   assert.equal(await p.evaluate(k=>localStorage.getItem(k),KEY),null);
  },false);
  await test(browser,'customer',async p=>{
   await p.goto(BASE+'pro.html');await p.locator('#denied').waitFor({state:'visible'});
   assert.equal(await p.locator('#portal').isVisible(),false);
  });
  for(const role of ['veterinarian','receptionist'])await test(browser,role,async(p,state)=>{
   await p.goto(BASE+'pro.html');await p.locator('#portal').waitFor({state:'visible'});
   assert.match(await p.locator('#clinicInfo').innerText(),new RegExp(role,'i'));
   assert.equal(await p.locator('#navPrice').isVisible(),false);
   state.assigned=false;await p.locator('#refreshDashboard').click();
   await p.locator('#dashboardStatus').getByText(/Unable to load clinic statistics/).waitFor();
   assert.equal(await p.locator('#metrics .metric').count(),0);
  });
  await test(browser,'veterinarian',async(p,state)=>{
   await p.goto(BASE+'professional-settings.html?clinic='+CLINIC);
   await p.locator('#panel').waitFor({state:'visible'});
   await p.locator('#language').selectOption('hi');
   assert.equal(await p.locator('html').getAttribute('lang'),'hi');
   await p.locator('#pricing').uncheck();await p.locator('#save').click();
   await p.getByText('Preferences saved',{exact:true}).waitFor();
   assert.equal(state.prefs.language,'hi');assert.equal(state.prefs.pricing,false);
   await p.reload();await p.locator('#panel').waitFor({state:'visible'});
   assert.equal(await p.locator('#language').inputValue(),'hi');
  });
  await test(browser,'veterinarian',async p=>{
   await p.goto(BASE+'professional-notifications.html?clinic='+CLINIC);
   await p.getByText('2 unread in loaded events').waitFor();
   await p.getByRole('button',{name:'Mark read'}).first().click();
   await p.getByText('1 unread in loaded events').waitFor();
   await p.locator('#filter').selectOption('read');
   assert.equal(await p.getByRole('button',{name:'Mark unread'}).count(),1);
  });
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
