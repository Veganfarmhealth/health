// B-10 isolated rescue evidence intake. No production activation or downloads.
// Inspect bytes in a trusted Edge runtime; private Storage has no user policies.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const bucket="vfh-rescue-evidence-private",maxBytes=5*1024*1024;
// Bound the actual streamed multipart body, not only the optional client-supplied
// Content-Length header. This prevents chunked/under-declared uploads from being
// fully buffered by formData() before the per-file size check.
async function boundedFormData(request:Request,limit:number):Promise<
 {kind:"ok";form:FormData}|{kind:"too_large"}|{kind:"invalid"}
>{
 if(!request.body)return {kind:"invalid"};
 const reader=request.body.getReader(),chunks:Uint8Array[]=[];
 let total=0;
 try{
  while(true){
   const part=await reader.read();
   if(part.done)break;
   total+=part.value.byteLength;
   if(total>limit){
    void reader.cancel().catch(()=>{});
    return {kind:"too_large"};
   }
   chunks.push(part.value);
  }
 }catch{
  return {kind:"invalid"};
 }
 const bytes=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 const headers=new Headers(request.headers);
 headers.delete("content-length");
 try{
  const bounded=new Request(request.url,{method:"POST",headers,body:bytes});
  return {kind:"ok",form:await bounded.formData()};
 }catch{
  return {kind:"invalid"};
 }
}

const allowedOrigins=new Set([
 "https://veganfarmhealth.github.io",
 "http://127.0.0.1:4173",
 "http://localhost:4173",
]);
const uuid=(v:string|null)=>!!v&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v);
const cors=(origin:string|null)=>({
 "Access-Control-Allow-Origin":origin&&allowedOrigins.has(origin)?origin:"https://veganfarmhealth.github.io",
 "Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
 "Access-Control-Allow-Methods":"GET,POST,OPTIONS",
 "Cache-Control":"no-store","Vary":"Origin",
});
function reply(body:unknown,status:number,headers:Record<string,string>){
 return new Response(JSON.stringify(body),{
  status,headers:{"Content-Type":"application/json; charset=utf-8",
   "X-Content-Type-Options":"nosniff",...headers}
 });
}
function detect(bytes:Uint8Array):string|null{
 const first=(numbers:number[])=>numbers.every((n,i)=>bytes[i]===n);
 if(bytes.length<8)return null;
 if(first([37,80,68,70,45]) &&
  new TextDecoder().decode(bytes.subarray(Math.max(0,bytes.length-1024))).includes("%%EOF"))
  return "application/pdf";
 if(bytes.length>=20&&first([137,80,78,71,13,10,26,10])&&
  firstLast(bytes,[0,0,0,0,73,69,78,68,174,66,96,130]))return "image/png";
 if(bytes.length>=6&&first([255,216,255])&&
  bytes.at(-2)===255&&bytes.at(-1)===217)return "image/jpeg";
 return null;
}
function firstLast(bytes:Uint8Array,end:number[]){
 return end.every((v,i)=>bytes[bytes.length-end.length+i]===v);
}
function extension(name:string,mime:string){
 const lower=name.toLowerCase().split(".").pop();
 return(mime==="application/pdf"&&lower==="pdf")
  ||(mime==="image/png"&&lower==="png")
  ||(mime==="image/jpeg"&&(lower==="jpg"||lower==="jpeg"));
}
async function hash(bytes:Uint8Array){
 const digest=await crypto.subtle.digest("SHA-256",bytes);
 return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,"0")).join("");
}
Deno.serve(async request=>{
 const origin=request.headers.get("Origin"),headers=cors(origin);
 if(request.method==="OPTIONS")
  return new Response(null,{status:204,headers});
 if(origin&&!allowedOrigins.has(origin))return reply({error:"Origin denied"},403,headers);
 if(!["GET","POST"].includes(request.method))
  return reply({error:"Method not supported"},405,headers);
 const authorization=request.headers.get("Authorization")||"";
 if(!/^Bearer [^\s]+$/.test(authorization))return reply({error:"Sign-in required"},401,headers);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),
  secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!secret)return reply({error:"Evidence service unavailable"},503,headers);
 const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
 const caller=createClient(url,anon,{global:{headers:{Authorization:authorization}},
  auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const identity=await admin.auth.getUser(authorization.slice(7)),actor=identity.data.user?.id;
  if(identity.error||!actor)return reply({error:"Invalid or expired session"},401,headers);
  const address=new URL(request.url);
  let emergency:string,action:string,description="",key="",file:File|null=null;
  if(request.method==="POST"){
   const declared=Number(request.headers.get("content-length")||"0");
   if(declared>maxBytes+65536)return reply({error:"Evidence exceeds 5 MiB"},413,headers);
   const parsed=await boundedFormData(request,maxBytes+65536);
   if(parsed.kind==="too_large")return reply({error:"Evidence request exceeds bounded multipart limit"},413,headers);
   if(parsed.kind!=="ok")return reply({error:"Malformed evidence upload"},400,headers);
   const form=parsed.form;
   emergency=String(form.get("emergency")||"");
   description=String(form.get("description")||"").trim();
   key=String(form.get("request_key")||"");
   const candidate=form.get("file");
   if(!(candidate instanceof File))return reply({error:"PDF, JPEG or PNG file required"},400,headers);
   file=candidate;action="upload";
  }else{
   emergency=String(address.searchParams.get("emergency")||"");
   action=address.searchParams.get("action")==="download"?"download":"list";
  }
  if(!uuid(emergency))return reply({error:"Invalid rescue case"},400,headers);
  const access=await caller.rpc("can_access_vfh_rescue_evidence",{p_emergency:emergency,p_action:action});
  if(access.error||access.data!==true)
   return reply({error:"Current case authorization or session denied"},403,headers);
  if(action==="download")return reply({
   error:"Evidence downloads are disabled pending independent malware screening and release certification."
  },403,headers);
  if(action==="list"){
   const list=await admin.from("vfh_rescue_evidence")
    .select("id,description,content_type,size_bytes,state,recorded_at")
    .eq("emergency_id",emergency).neq("state","failed")
    .order("recorded_at",{ascending:false}).limit(20);
   if(list.error)throw Error("private metadata query");
   return reply({evidence:list.data||[],
    quarantine_notice:"All evidence is quarantined. Downloads are disabled until independent clearance is certified."},200,headers);
  }
  if(!file||!uuid(key)||description.length<8||description.length>250||
   file.size<1||file.size>maxBytes)
   return reply({error:"Valid retry key, description and 1 byte–5 MiB file required"},400,headers);
  const bytes=new Uint8Array(await file.arrayBuffer());
  const mime=detect(bytes);
  if(!mime||mime!==file.type||!extension(file.name,mime))
   return reply({error:"Actual file signature, type and extension do not agree"},415,headers);
  const digest=await hash(bytes);
  const reserved=await admin.rpc("service_reserve_vfh_rescue_evidence",{
   p_actor:actor,p_emergency:emergency,p_key:key,p_mime:mime,
   p_bytes:bytes.length,p_sha:digest,p_description:description,
  });
  if(reserved.error||!reserved.data?.id||!reserved.data?.path)
   return reply({error:"Evidence reservation refused or case limit reached"},409,headers);
  if(reserved.data.reused){
   if(reserved.data.state==="quarantined")
    return reply({id:reserved.data.id,state:"quarantined",reused:true},200,headers);
   return reply({error:"Evidence request already used; create a fresh retry key"},409,headers);
  }
  const upload=await admin.storage.from(bucket).upload(reserved.data.path,bytes,{
   contentType:mime,upsert:false,cacheControl:"0",
  });
  if(upload.error){
   await admin.storage.from(bucket).remove([reserved.data.path]);
   await admin.rpc("service_finish_vfh_rescue_evidence",{
    p_id:reserved.data.id,p_actor:actor,p_success:false,
   });
   return reply({error:"Private evidence upload failed; use a new retry key"},503,headers);
  }
  const finished=await admin.rpc("service_finish_vfh_rescue_evidence",{
   p_id:reserved.data.id,p_actor:actor,p_success:true,
  });
  if(finished.error||finished.data!==true){
   await admin.storage.from(bucket).remove([reserved.data.path]);
   return reply({error:"Quarantine confirmation unavailable; evidence inaccessible"},503,headers);
  }
  return reply({id:reserved.data.id,state:"quarantined",reused:false},201,headers);
 }catch{
  return reply({error:"Evidence operation failed securely"},503,headers);
 }
});
