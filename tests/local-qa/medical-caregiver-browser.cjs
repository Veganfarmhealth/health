/* Phase 12 Feature 13: genuine owner/caregiver browser with disposable Supabase Auth and Storage.
 * Uses synthetic PDF bytes only. Checks mobile, desktop and WCAG axe.
 */
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {chromium}=require('playwright'),AxeBuilder=require('@axe-core/playwright').default;
const base='http://127.0.0.1:54321',app='http://127.0.0.1:4173',anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);let count=0;
function pass(name,condition){assert.ok(condition,name);count++;console.log('PASS caregiver browser '+name)}
async function api(path,method='GET',body,token=anon){
 const r=await fetch(base+path,{method,headers:{apikey:anon,Authorization:'Bearer '+token,Prefer:'return=representation',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{}return{ok:r.ok,data};
}
async function user(label){
 const email='caregiver-ui-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+randomUUID();
 const a=await api('/auth/v1/admin/users','POST',{email,password,email_confirm:true},service);assert.ok(a.ok);
 const t=await api('/auth/v1/token?grant_type=password','POST',{email,password});assert.ok(t.ok);
 return{id:a.data.id,session:t.data,token:t.data.access_token};
}
async function pageFor(browser,who,viewport){
 const context=await browser.newContext({viewport,reducedMotion:'reduce',acceptDownloads:true});
 await context.route('https://fkktmbffvwyhgcbppwtv.supabase.co/**',route=>route.abort());
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==app||!(u.pathname.endsWith('.html')||u.pathname.endsWith('.js')))return route.continue();
  const response=await route.fetch();
  const body=(await response.text()).replaceAll('https://fkktmbffvwyhgcbppwtv.supabase.co',base).replace(/sb_publishable_[A-Za-z0-9_-]+/g,anon);
  return route.fulfill({response,body,contentType:u.pathname.endsWith('.html')?'text/html':'application/javascript'});
 });
 const page=await context.newPage();
 await page.goto(app+'/emergency.html',{waitUntil:'domcontentloaded'});
 await page.evaluate(async({base,anon,session})=>{
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
  const c=createClient(base,anon);
  const result=await c.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
  if(result.error||!result.data.session)throw Error('Genuine local session setup failed');
 },{base,anon,session:who.session});
 await page.goto(app+'/caregiver-medical.html',{waitUntil:'domcontentloaded'});
 return {context,page};
}
(async()=>{
 const [owner,caregiver,other]=await Promise.all(['owner','caregiver','outsider'].map(user));
 const animal=await api('/rest/v1/customer_animals?select=*','POST',{name:'Synthetic rescued dog',species:'Dog'},owner.token);
 assert.ok(animal.ok&&animal.data.length===1);
 const animalId=animal.data[0].id,path=owner.id+'/'+animalId+'/'+randomUUID()+'.pdf';
 const bytes=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n');
 const upload=await fetch(base+'/storage/v1/object/vfh-medical-private/'+path,{method:'POST',headers:{apikey:anon,Authorization:'Bearer '+owner.token,'Content-Type':'application/pdf'},body:bytes});
 assert.ok(upload.ok,'Synthetic file uploaded');
 const d=await api('/rest/v1/animal_medical_documents?select=*','POST',{user_id:owner.id,animal_id:animalId,storage_path:path,document_kind:'report',display_name:'Synthetic caregiver test report',content_type:'application/pdf',file_size_bytes:bytes.length},owner.token);
 assert.ok(d.ok&&d.data.length===1);
 const browser=await chromium.launch();
 try{
  const own=await pageFor(browser,owner,{width:390,height:844});
  let invite;
  try{
   const page=own.page;
   await page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   await page.waitForFunction(()=>document.querySelector('#ownerDocument')?.options.length>1);
   pass('genuine signed-in owner sees private document',await page.locator('#ownerDocument').locator('option').count()===2);
   await page.locator('#ownerDocument').selectOption(d.data[0].id);
   await page.locator('#duration').selectOption('12');
   await page.locator('#issueConsent').check();
   await page.locator('#issueButton').click();
   await page.locator('#invitationPanel').waitFor({state:'visible',timeout:30000});
   invite=await page.locator('#inviteOutput').inputValue();
   pass('owner browser creates a one-use invitation',/^[0-9a-f-]{36}$/i.test(invite));
   await page.getByText('Awaiting acceptance',{exact:false}).waitFor({timeout:30000});
   pass('owner sees pending permission, but not a public medical URL',(await page.locator('#ownerGrants').innerText()).includes('Awaiting acceptance')&&!page.url().includes('storage'));
   pass('owner private UI fits mobile viewport',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   const a11y=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   console.log('CAREGIVER OWNER AXE '+JSON.stringify(a11y.violations.map(v=>({id:v.id,impact:v.impact}))));
   pass('owner screen has no serious or critical axe violations',!a11y.violations.some(v=>['serious','critical'].includes(v.impact)));
  }finally{await own.context.close()}
  const care=await pageFor(browser,caregiver,{width:390,height:844});
  try{
   const page=care.page;
   await page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   await page.waitForFunction(()=>document.querySelector('#ownerDocument')?.options.length===1);
   await page.getByText('No currently authorized caregiver attachments.',{exact:false}).waitFor({timeout:30000});
   pass('caregiver cannot see owner-only document choices',await page.locator('#ownerDocument option').count()===1);
   pass('caregiver has no attachments before accepting',(await page.locator('#caregiverGrants').innerText()).includes('No currently authorized'));
   await page.locator('#inviteToken').fill(invite);
   await page.locator('#acceptConsent').check();
   await page.locator('#acceptButton').click();
   await page.getByText('Read-only caregiver access accepted for one owner-selected attachment.').waitFor({timeout:30000});
   pass('caregiver accepts invitation in authenticated browser',await page.locator('#caregiverGrants article').count()===1);
   pass('caregiver inbox reveals no full file path or owner email',!(await page.locator('#caregiverGrants').innerText()).includes(path)&&!(await page.locator('#caregiverGrants').innerText()).includes('@'));
   const downloadPromise=page.waitForEvent('download',{timeout:15000});
   await page.getByRole('button',{name:'Download authorized attachment'}).click();
   const downloaded=await downloadPromise;
   pass('caregiver browser downloads explicitly shared private file',!!downloaded.suggestedFilename());
   const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   console.log('CAREGIVER ACCEPTED AXE '+JSON.stringify(axe.violations.map(v=>({id:v.id,impact:v.impact}))));
   pass('accepted caregiver screen has no serious or critical axe violations',!axe.violations.some(v=>['serious','critical'].includes(v.impact)));
   pass('caregiver screen fits 390px mobile viewport',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   // Owner revokes access while this independent caregiver browser remains open.
   const ownerRevocation=await api('/rest/v1/rpc/medical_revoke_caregiver','POST',{p_grant:(await api('/rest/v1/medical_caregiver_grants?select=id&document_id=eq.'+d.data[0].id,'GET',undefined,owner.token)).data?.[0]?.id},owner.token);
   assert.ok(ownerRevocation.ok&&ownerRevocation.data===true,'synthetic owner revocation succeeded');
   await page.locator('#refreshCaregiver').click();
   await page.getByText('No currently authorized caregiver attachments.',{exact:false}).waitFor({timeout:30000});
   pass('owner revocation removes private caregiver card on active browser',await page.locator('#caregiverGrants article').count()===0);
   const revokedDownload=await fetch(base+'/storage/v1/object/authenticated/vfh-medical-private/'+path,{headers:{apikey:anon,Authorization:'Bearer '+caregiver.token}});
   pass('owner revocation blocks caregiver Storage access on active browser',!revokedDownload.ok);
   const newInvitation=await api('/rest/v1/rpc/medical_invite_caregiver','POST',{p_document:d.data[0].id,p_hours:12,p_confirm:true},owner.token);
   assert.ok(newInvitation.ok,'separate new owner grant fixture');
   await page.locator('#inviteToken').fill(newInvitation.data);
   await page.locator('#acceptConsent').check();
   await page.locator('#acceptButton').click();
   await page.getByText('Read-only caregiver access accepted for one owner-selected attachment.',{exact:false}).waitFor({timeout:30000});
   pass('revoked caregiver needs entirely new explicit invitation to regain access',await page.locator('#caregiverGrants article').count()===1);
   page.once('dialog',d=>d.accept());
   await page.getByRole('button',{name:'Stop my access'}).click();
   await page.getByText('You no longer have caregiver access to that attachment.').waitFor({timeout:30000});
   pass('caregiver can revoke their own access in browser',await page.locator('#caregiverGrants article').count()===0);
   const forbidden=await fetch(base+'/storage/v1/object/authenticated/vfh-medical-private/'+path,{headers:{apikey:anon,Authorization:'Bearer '+caregiver.token}});
   pass('after caregiver withdrawal direct Storage file read denied',!forbidden.ok);
  }finally{await care.context.close()}
  const stranger=await pageFor(browser,other,{width:1440,height:900});
  try{
   await stranger.page.locator('#workspace').waitFor({state:'visible',timeout:30000});
   pass('unrelated authenticated user sees zero shared files',await stranger.page.locator('#caregiverGrants article').count()===0);
   pass('desktop caregiver page has no overflow',await stranger.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  }finally{await stranger.context.close()}
 }finally{await browser.close()}
 console.log('FEATURE13 AUTHENTICATED CAREGIVER BROWSER TOTAL '+count+' PASSED; synthetic JWT, PDF and Chromium only');
})().catch(error=>{console.error('FAIL caregiver browser '+String(error.stack||error));process.exitCode=1});
