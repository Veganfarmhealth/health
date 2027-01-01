const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {webkit}=require('playwright');

(async()=>{
 const browser=await webkit.launch();
 const file=path.join(os.tmpdir(),'webkit-file-input-'+randomUUID()+'.pdf');
 try{
  fs.writeFileSync(file,Buffer.from('%PDF-1.4\\n%%EOF\\n'),{mode:0o600});
  const page=await browser.newPage();
  const events=[];
  page.on('crash',()=>events.push('PAGE_CRASH'));
  page.on('pageerror',e=>events.push(e.message));
  await page.setContent('<!doctype html><label>Evidence<input id="file" type="file" accept=".pdf,application/pdf"></label>');
  await page.locator('#file').setInputFiles(file);
  const selected=await page.locator('#file').evaluate(el=>({count:el.files.length,name:el.files[0]?.name,size:el.files[0]?.size,type:el.files[0]?.type}));
  assert.equal(selected.count,1,'WebKit must select one real local file');
  assert.equal(selected.size,15,'WebKit must expose exact PDF bytes');
  assert.ok(selected.name.endsWith('.pdf'),'WebKit must preserve PDF filename');
  assert.deepEqual(events,[],'WebKit file-input smoke must not crash or throw');
  console.log('PASS isolated WebKit native file input '+JSON.stringify(selected));
 }finally{
  fs.rmSync(file,{force:true});
  await browser.close();
 }
})().catch(error=>{console.error('FAIL isolated WebKit file input '+String(error.stack||error));process.exitCode=1});
