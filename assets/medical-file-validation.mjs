/* Feature 13: bounded client-side file format verification.
 * This is NOT malware scanning, sanitization, quarantine clearance or clinical approval.
 * Private Storage ownership restrictions remain the security boundary.
 */
const limit=5*1024*1024;
const types={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'};
const starts=(bytes,signature)=>bytes.length>=signature.length&&signature.every((value,i)=>bytes[i]===value);
const asText=bytes=>String.fromCharCode(...bytes);
export async function verifyMedicalFile(file){
 if(!file||!Object.hasOwn(types,file.type)||file.size<1||file.size>limit)
  throw Error('Choose a PDF, JPEG or PNG file not exceeding 5 MB.');
 const [head,tail]=await Promise.all([
  file.slice(0,64).arrayBuffer().then(b=>new Uint8Array(b)),
  file.slice(Math.max(0,file.size-1024)).arrayBuffer().then(b=>new Uint8Array(b))
 ]);
 const mime=file.type;
 if(mime==='application/pdf'){
  if(!/^%PDF-[12]\.[0-9]/.test(asText(head.subarray(0,8)))||
     !/%%EOF(?:[\x00\x09-\x0d\x20])*$/u.test(asText(tail)))
   throw Error('PDF file content or ending does not match its declared format.');
 }else if(mime==='image/png'){
  const signature=[137,80,78,71,13,10,26,10];
  const view=new DataView(head.buffer,head.byteOffset,head.byteLength);
  const iend=[0,0,0,0,73,69,78,68,174,66,96,130];
  if(!starts(head,signature)||head.length<24||view.getUint32(8,false)!==13||
     asText(head.subarray(12,16))!=='IHDR'||tail.length<12||
     !starts(tail.subarray(tail.length-12),iend))
   throw Error('PNG file structure does not match its declared format.');
  const width=view.getUint32(16,false),height=view.getUint32(20,false);
  if(!width||!height||width>4096||height>4096)
   throw Error('Image dimensions must be 4096 pixels or less.');
 }else{
  if(!starts(head,[255,216,255])||tail.length<2||
     tail[tail.length-2]!==255||tail[tail.length-1]!==217)
   throw Error('JPEG file structure does not match its declared format.');
 }
 if(mime!=='application/pdf'&&typeof window!=='undefined'){
  if(typeof createImageBitmap!=='function')throw Error('This browser cannot safely decode the selected image.');
  let decoded;
  try{decoded=await createImageBitmap(file);
   if(decoded.width<1||decoded.height<1||decoded.width>4096||decoded.height>4096)
    throw Error('Image dimensions must be 4096 pixels or less.');
  }catch(error){
   if(error.message?.includes('Image dimensions'))throw error;
   throw Error('Selected image cannot be decoded safely by this browser.');
  }finally{decoded?.close();}
 }
 return {extension:types[mime],mime,size:file.size};
}
