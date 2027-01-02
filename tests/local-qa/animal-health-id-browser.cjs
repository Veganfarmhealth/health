/* Feature 12 Stage 1A genuine browser acceptance with throwaway Supabase Auth users. */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{chromium}=require('playwright');
const grantLoopbackAccess=require('./grant-loopback-access.cjs');
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service,'Local keys required');
let count=0;function pass(name,ok){assert.ok(ok,name);count++;console.log('PASS animal ID browser '+name)}
async function req(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Accept:'application/json',Prefer:'return=representation',
  ...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const raw=await r.text();let data=null;try{data=JSON.parse(raw)}catch{}
 return {ok:r.ok,data,status:r.status};
}
async function user(tag){
 const email='animal-browser-'+tag+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const u=await req('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(u.ok);
 const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(s.ok&&s.data?.access_token);
 return {id:u.data.id,email,password,session:s.data,token:s.data.access_token};
}
async function sessionPage(browser,who){
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await grantLoopbackAccess(context,app);
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin==='https://fkktmbffvwyhgcbppwtv.supabase.co')return route.abort();
  if(u.origin!==app||!(u.pathname.endsWith('.html')||u.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch();
  const data=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  await route.fulfill({response,body:data,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();
 await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,email,password,id})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.121.0');
  const client=createClient(base,anon);
  const login=await client.auth.signInWithPassword({email,password});
  if(login.error||!login.data.session)throw Error('Genuine browser Auth failed: '+(login.error?.code||login.error?.name||'no-session'));
  const verified=await client.auth.getUser();
  if(verified.error||verified.data.user?.id!==id)throw Error('Browser identity verification failed');
 },{base,anon,email:who.email,password:who.password,id:who.id});
 await page.goto(app+'/animal-health-id.html',{waitUntil:'domcontentloaded'});
 return {context,page};
}
async function main(){
 const [owner,other]=await Promise.all([user('owner'),user('other')]);
 const a=await req('/rest/v1/customer_animals?select=*','POST',{name:'Local Browser Animal',species:'Dog'},owner.token);
 assert.ok(a.ok&&a.data?.length===1,'Animal fixture exists');
 const browser=await chromium.launch();
 try{
  const own=await sessionPage(browser,owner);
  let stableId;
  try{
   await own.page.locator('#animals .card').waitFor({state:'visible',timeout:30000});
   pass('genuine owner sees private animal page',await own.page.locator('#animals .card h2').innerText()==='Local Browser Animal · Dog');
   await own.page.getByText('Create permanent ID').click();
   await own.page.locator('#animals .card > p.id').getByText(/^VFH-[A-F0-9]{32}$/).waitFor({timeout:30000});
   stableId=await own.page.locator('#animals .card > p.id').innerText();
   pass('owner browser successfully creates permanent health ID',/^VFH-[A-F0-9]{32}$/.test(stableId));
   await own.page.reload({waitUntil:'domcontentloaded'});
   await own.page.locator('#animals .card > p.id').getByText(stableId).waitFor({timeout:30000});
   pass('stable ID survives page reload',await own.page.locator('#animals .card > p.id').innerText()===stableId);

   const card=own.page.locator('#animals .card').first();
   const clinicalLink=card.getByRole('link',{name:'Manage clinic consent, vaccinations and clinical timeline'});
   pass('animal identity routes only to matching owner-protected medical consent page',
     (await clinicalLink.getAttribute('href'))==='medical-timeline.html?animal='+a.data[0].id);
   pass('private documents remain a separate restricted account workflow',
     (await card.getByRole('link',{name:'Manage private medical documents'}).getAttribute('href'))==='account.html#medicalRecords');
   await card.getByRole('button',{name:'Show private ID card'}).click();
   await card.getByRole('img',{name:'Private Animal Health ID QR'}).waitFor({state:'visible',timeout:20000});
   pass('owner-only animal ID card renders a QR with no public lookup link',(await card.locator('.id-ticket img').getAttribute('src')).startsWith('data:image/png;base64,')&&!(await card.locator('.id-ticket').innerText()).includes(owner.id));
   pass('owner ID card displays exactly its stable opaque identifier',(await card.locator('.id-ticket .id').innerText())===stableId);
   await card.getByRole('button',{name:'Hide private ID card'}).click();
   pass('private QR can be hidden without clearing the stable ID',await card.locator('.id-ticket').isHidden());
   const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMB/DXemwAAAABJRU5ErkJggg==','base64');
   await card.locator('input[type=file]').setInputFiles({name:'synthetic-animal.png',mimeType:'image/png',buffer:png});
   await card.getByRole('button',{name:'Save private photo'}).click();
   // A valid PNG must pass the browser decoder before Storage upload.
   // Surface the actual user-visible error immediately instead of a 30-second
   // success-only wait with no diagnostic information.
   await card.locator('.identity-photo-controls [role=status]').filter({hasText:/\S/}).waitFor({timeout:30000});
   const photoMessage=await card.locator('.identity-photo-controls [role=status]').innerText();
   assert.equal(photoMessage,'Private animal photograph saved.','Real private photo workflow must save: '+photoMessage);
   await card.getByRole('img',{name:'Private identity photograph of Local Browser Animal'}).waitFor({state:'visible',timeout:30000});
   pass('authenticated owner uploads a genuinely stored private PNG',await card.locator('.identity-photo').evaluate(el=>el.src.startsWith('blob:')));
   const photoMeta=await req('/rest/v1/animal_identity_photos?select=storage_path&animal_id=eq.'+a.data[0].id,'GET',undefined,owner.token);
   pass('uploaded private animal photo metadata is persisted by genuine RPC',photoMeta.ok&&photoMeta.data.length===1&&photoMeta.data[0].storage_path.startsWith(owner.id+'/'+a.data[0].id+'/'));
   await own.page.reload({waitUntil:'domcontentloaded'});
   await own.page.locator('#animals .identity-photo').waitFor({state:'visible',timeout:30000});
   pass('owner photograph survives real browser reload without signed public link',await own.page.locator('.identity-photo').evaluate(el=>el.src.startsWith('blob:')));

   const detail=own.page.locator('.identity-editor').filter({hasText:'Animal identity details'}).first();
   await detail.getByLabel('Breed (optional)').fill('Indie');
   await detail.getByLabel('Approximate age in months (optional)').fill('18');
   await detail.getByLabel('Sex (optional)').selectOption('female');
   await detail.getByLabel('Identifying marks (optional)').fill('White patch on right ear');
   await detail.getByRole('button',{name:'Save animal details'}).click();
   await detail.getByText('Private animal details saved with permanent correction audit.').waitFor({timeout:30000});
   pass('owner saves optional structured identification fields',await detail.locator('.identity-details').innerText().then(s=>s.includes('Indie')&&s.includes('18 months')&&s.includes('White patch')));
   await detail.getByRole('button',{name:'View private correction history'}).click();
   await detail.getByText('identifying marks: not recorded → White patch on right ear',{exact:false}).waitFor({timeout:30000});
   pass('authenticated mobile owner can inspect immutable identity correction history',
     await detail.locator('article').first().innerText().then(s=>s.includes('Indie')&&s.includes('White patch')));
   await own.page.reload({waitUntil:'domcontentloaded'});
   await own.page.locator('.identity-editor .identity-details').waitFor({state:'visible',timeout:30000});
   pass('owner identity attributes survive session-backed reload',await own.page.locator('.identity-details').first().innerText().then(s=>s.includes('Indie')&&s.includes('18 months')&&s.includes('female')));
   await own.page.locator('.identity-photo').first().waitFor({state:'visible',timeout:30000});
   await own.page.getByRole('button',{name:'Remove private photo'}).first().click();
   await own.page.getByText('Private photograph removed from animal identity and private Storage.').waitFor({timeout:30000});
   pass('owner removes previously saved photo from private identity',await own.page.locator('.identity-photo').first().isHidden());
   const afterRemoval=await fetch(base+'/storage/v1/object/authenticated/vfh-animal-photo-private/'+photoMeta.data[0].storage_path,{
    headers:{apikey:anon,Authorization:'Bearer '+owner.token}});
   pass('owner photo removal also deletes underlying private Storage bytes',!afterRemoval.ok);
   await own.page.reload({waitUntil:'domcontentloaded'});
   await own.page.locator('.identity-editor .identity-details').waitFor({state:'visible',timeout:30000});
   pass('removed photo stays absent after reload',await own.page.locator('.identity-photo').count()===1&&await own.page.locator('.identity-photo').first().isHidden());
   pass('private opaque animal ID persists after details and photo removal',(await own.page.locator('#animals .card > p.id').innerText())===stableId);

   pass('owner mobile UI fits viewport',await own.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  }finally{await own.context.close();}
  const foreign=await sessionPage(browser,other);
  try{
   await foreign.page.getByText('No animal records found.').waitFor({timeout:30000});
   pass('unrelated signed-in customer sees no animal identifiers',await foreign.page.locator('.id').count()===0);
   pass('unrelated customer sees no private identity photos or QR cards',await foreign.page.locator('.identity-photo,.id-ticket').count()===0);
  }finally{await foreign.context.close();}
 }finally{await browser.close();}
 console.log('FEATURE12 ANIMAL ID BROWSER TOTAL '+count+' PASSED: genuine local sessions and Chromium');
}
main().catch(e=>{console.error('FAIL animal ID browser QA '+String(e?.message||'unknown').replace(/VFH-[0-9A-F]{32}/g,'[REDACTED]'));process.exitCode=1});
