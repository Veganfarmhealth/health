/* Feature 19 — external editorial photo availability.
   HTTP and MIME check only. No scraping, download or production mutation.
   External CDN/network availability may be transient; failures block release review
   rather than silently claiming photo acceptance. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const css=fs.readFileSync('assets/feature19-cinematic.css','utf8');
const url=css.match(/url\('(https:\/\/images\.unsplash\.com\/[^']+)'\)/)?.[1];
assert.ok(url,'Hero photo must use an explicit HTTPS image URL');
const controller=new AbortController();
const timeout=setTimeout(()=>controller.abort(),16000);
(async()=>{
 try{
  const result=await fetch(url,{method:'GET',signal:controller.signal,headers:{Accept:'image/avif,image/webp,image/*'}});
  assert.ok(result.ok,'Editorial image HTTP '+result.status);
  assert.match(result.headers.get('content-type')||'',/^image\//,'Editorial asset must be an image');
  const size=Number(result.headers.get('content-length')||0);
  if(size>0)assert.ok(size<1500000,'Photo exceeds 1.5 MB response budget');
  console.log('FEATURE19 PHOTO EXTERNAL AVAILABILITY PASS: '+result.status+' '+result.headers.get('content-type')+(size?' '+size+' bytes':' size unspecified'));
 }finally{clearTimeout(timeout)}
})().catch(e=>{console.error('FAIL Feature19 external hero image verification: '+String(e?.message||e));process.exitCode=1});
