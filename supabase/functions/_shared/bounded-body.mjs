// Shared, byte-bounded request readers for Supabase Edge Functions.
// Do not trust Content-Length: count actual streamed bytes before parsing/buffering.
export async function readBoundedBytes(request,limit){
 if(!Number.isSafeInteger(limit)||limit<1||!request.body)return {kind:"invalid"};
 const reader=request.body.getReader(),chunks=[];let total=0;
 try{
  while(true){
   const part=await reader.read();if(part.done)break;
   total+=part.value.byteLength;
   if(total>limit){
    // Do not wait for an upstream request stream to finish cancellation before
    // returning the rejection response. The reader is abandoned immediately.
    void reader.cancel().catch(()=>{});
    return {kind:"too_large",bytesRead:total};
   }
   chunks.push(part.value);
  }
 }catch{return {kind:"invalid"};}
 const bytes=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 return {kind:"ok",bytes};
}

export async function boundedFormData(request,limit){
 const bounded=await readBoundedBytes(request,limit);
 if(bounded.kind!=="ok")return bounded.kind==="too_large"?{kind:"too_large"}:{kind:"invalid"};
 const headers=new Headers(request.headers);headers.delete("content-length");
 try{
  const copy=new Request(request.url,{method:"POST",headers,body:bounded.bytes});
  return {kind:"ok",form:await copy.formData()};
 }catch{return {kind:"invalid"};}
}

export async function boundedText(request,limit){
 const bounded=await readBoundedBytes(request,limit);
 if(bounded.kind!=="ok")return bounded.kind==="too_large"?{kind:"too_large"}:{kind:"invalid"};
 try{return {kind:"ok",text:new TextDecoder("utf-8",{fatal:true}).decode(bounded.bytes)};}
 catch{return {kind:"invalid"};}
}
