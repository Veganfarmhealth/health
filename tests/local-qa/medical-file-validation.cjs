/* Format-only safety regression; not a malware scanning or clinical validity test. */
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
let passed=0;
const pass=(name)=>{passed++;console.log('PASS medical format '+name)};
const make=(contents,type)=>new Blob(contents,{type});
(async()=>{
 const {verifyMedicalFile}=await import(pathToFileURL(path.resolve(__dirname,'../../assets/medical-file-validation.mjs')).href);
 const pdf=make([Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n')],'application/pdf');
 assert.deepEqual((await verifyMedicalFile(pdf)).extension,'pdf');pass('valid synthetic PDF header and footer');
 const png=make([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMB/DXemwAAAABJRU5ErkJggg==','base64')],'image/png');
 assert.equal((await verifyMedicalFile(png)).extension,'png');pass('valid synthetic PNG signature and bounded dimensions');
 async function rejects(name,blob){
  await assert.rejects(()=>verifyMedicalFile(blob));pass(name);
 }
 await rejects('plain text claiming PDF is refused',make(['not a PDF'],'application/pdf'));
 await rejects('PDF content with image MIME refused',make([await pdf.arrayBuffer()],'image/png'));
 await rejects('PDF with no EOF refused',make(['%PDF-1.4\nmissing trailer'],'application/pdf'));
 await rejects('PNG without IEND refused',make([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91Jpz','base64')],'image/png'));
 const large=make([new Uint8Array(5*1024*1024+1)],'application/pdf');
 await rejects('oversized file rejected before reading',large);
 await rejects('unsupported MIME rejected',make(['abc'],'text/plain'));
 await rejects('zero-byte file rejected',make([],'application/pdf'));
 const jpeg=make([Uint8Array.from([255,216,255,224,0,2,255,217])],'image/jpeg');
 assert.equal((await verifyMedicalFile(jpeg)).extension,'jpg');pass('JPEG header and trailer recognized; browser decoding checked separately');
 console.log('FEATURE13 MEDICAL FILE FORMAT TOTAL '+passed+' PASSED; signatures only, not malware scanning');
})().catch(e=>{console.error('FAIL medical file format QA '+e.message);process.exitCode=1});
