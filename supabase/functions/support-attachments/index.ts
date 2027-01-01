// B-09 trusted private support attachments. No public URLs or signed URLs.
// Deno Edge Function: only here do we inspect actual file bytes.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const bucket="vfh-support-private",limit=5*1024*1024;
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
const cors=(origin:string|null)=>{
 const ok=origin&&allowedOrigins.has(origin);
 return {
  "Access-Control-Allow-Origin":ok?origin!:"https://veganfarmhealth.github.io",
  "Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
  "Access-Control-Allow-Methods":"GET,POST,OPTIONS",
  "Vary":"Origin","Cache-Control":"no-store",
 };
};
function json(body:unknown,status:number,headers:Record<string,string>){
 return new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8",...headers}});
}
function verifyType(bytes:Uint8Array):string|null{
 if(bytes.length<8)return null;
 const prefix=(arr:number[])=>arr.every((byte,i)=>bytes[i]===byte);
 if(prefix([0x25,0x50,0x44,0x46,0x2d]) &&
  new TextDecoder().decode(bytes.subarray(Math.max(0,bytes.length-1024))).includes("%%EOF"))return"application/pdf";
 if(bytes.length>=24&&prefix([137,80,78,71,13,10,26,10])&&
   // IEND signature is the final 12 bytes in a normal PNG.
   bytes.subarray(-8,-4).every((v,i)=>v===[73,69,78,68][i])
   &&bytes[bytes.length-4]!==undefined)return"image/png";
 if(bytes.length>=6&&prefix([255,216,255])&&
  bytes[bytes.length-2]===255&&bytes[bytes.length-1]===217)return"image/jpeg";
 return null;
}
const ext=(name:string,type:string)=>{
 const suffix=name.toLowerCase().split(".").pop();
 return(type==="application/pdf"&&suffix==="pdf")||
 (type==="image/png"&&suffix==="png")||
 (type==="image/jpeg"&&(suffix==="jpg"||suffix==="jpeg"));
};
const filename=(name:string)=>name.replace(/[\\/\u0000-\u001f\u007f]/g,"_").trim().slice(0,120);
const uuid=(v:string|null)=>!!v&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const sha=async(bytes:Uint8Array)=>{
 const digest=await crypto.subtle.digest("SHA-256",bytes);
 return Array.from(new Uint8Array(digest)).map(n=>n.toString(16).padStart(2,"0")).join("");
};
Deno.serve(async(req)=>{
 const headers=cors(req.headers.get("Origin")),origin=req.headers.get("Origin");
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(origin&&!allowedOrigins.has(origin))return json({error:"Origin not allowed"},403,headers);
 if(req.method!=="GET"&&req.method!=="POST")return json({error:"Method not supported"},405,headers);
 const raw=req.headers.get("Authorization")||"";
 if(!/^Bearer [^\s]+$/.test(raw))return json({error:"Sign-in required"},401,headers);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),
  service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return json({error:"Attachment service unavailable"},503,headers);
 const token=raw.slice(7);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const caller=createClient(url,anon,{global:{headers:{Authorization:raw}},auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const userResult=await admin.auth.getUser(token),actor=userResult.data.user?.id;
  if(userResult.error||!actor)return json({error:"Session expired or invalid"},401,headers);
  const address=new URL(req.url);
  let ticket:string|null=null,action:string;
  let file:File|null=null,requestKey:string|null=null;
  if(req.method==="POST"){
   const declared=Number(req.headers.get("content-length")||"0");
   if(declared>limit+65536)return json({error:"File exceeds 5 MiB limit"},413,headers);
   const parsed=await boundedFormData(req,limit+65536);
   if(parsed.kind==="too_large")return json({error:"Attachment request exceeds bounded multipart limit"},413,headers);
   if(parsed.kind!=="ok")return json({error:"Malformed attachment upload"},400,headers);
   const form=parsed.form;
   ticket=String(form.get("ticket")||"");
   requestKey=String(form.get("request_key")||"");
   const candidate=form.get("file");
   if(!(candidate instanceof File))return json({error:"Select PDF, JPEG or PNG"},400,headers);
   file=candidate;action="upload";
  }else{
   ticket=address.searchParams.get("ticket");action=address.searchParams.get("action")==="download"?"download":"list";
  }
  if(!uuid(ticket))return json({error:"Invalid ticket reference"},400,headers);
  // RLS-scoped user JWT + live auth.sessions + account-enforcement validation.
  const permission=await caller.rpc("can_access_health_support_attachment",{p_ticket:ticket,p_action:action});
  if(permission.error||permission.data!==true)return json({error:"Ticket unavailable or session revoked"},403,headers);
  if(action==="list"){
   const {data,error}=await admin.from("health_support_attachments")
     .select("id,display_name,content_type,size_bytes,state,created_at")
     .eq("ticket_id",ticket).neq("state","failed")
     .order("created_at",{ascending:false}).limit(20);
   if(error)throw Error("attachment list");
   return json({attachments:data||[],quarantine_notice:"Downloads are disabled until independent safety screening is recorded."},200,headers);
  }
  if(action==="upload"){
   if(!file||!uuid(requestKey)||file.size<1||file.size>limit)
    return json({error:"File must be 1 byte to 5 MiB and include a valid retry key"},400,headers);
   const bytes=new Uint8Array(await file.arrayBuffer());
   const kind=verifyType(bytes),name=filename(file.name);
   if(!kind||!ext(name,kind)||file.type!==kind)
    return json({error:"File signature, type and extension must match PDF, JPEG or PNG"},415,headers);
   const digest=await sha(bytes);
   const expired=await admin.rpc("service_expire_stale_support_attachments",{p_actor:actor,p_ticket:ticket});
   if(expired.error)return json({error:"Failed to validate interrupted uploads"},503,headers);
   if(Array.isArray(expired.data)&&expired.data.length){
    const removed=await admin.storage.from(bucket).remove(expired.data.map((x:{path:string})=>x.path));
    if(removed.error)return json({error:"Stale attachment cleanup unavailable"},503,headers);
   }
   const {data:reservation,error:reserveError}=await admin.rpc("service_reserve_health_support_attachment",{
    p_actor:actor,p_ticket:ticket,p_key:requestKey,p_name:name,
    p_mime:kind,p_bytes:bytes.length,p_sha:digest,
   });
   if(reserveError||!reservation?.id||!reservation?.path)
    return json({error:"Upload denied, limited or already in progress"},409,headers);
   if(reservation.reused&&["quarantined","cleared"].includes(reservation.state))
    return json({id:reservation.id,state:reservation.state,reused:true},200,headers);
   if(reservation.reused&&reservation.state==="uploading"&&!reservation.retry_allowed)
    return json({error:"Upload is already processing. Retry after its state changes."},409,headers);
   const up=await admin.storage.from(bucket).upload(reservation.path,bytes,{
    contentType:kind,upsert:false,cacheControl:"0",
   });
   if(up.error){
    await admin.storage.from(bucket).remove([reservation.path]);
    await admin.rpc("service_finish_health_support_attachment",{p_id:reservation.id,p_actor:actor,p_success:false});
    return json({error:"Private Storage upload failed; retry with a new submission"},503,headers);
   }
   const finished=await admin.rpc("service_finish_health_support_attachment",{
    p_id:reservation.id,p_actor:actor,p_success:true,
   });
   if(finished.error||finished.data!==true){
    await admin.storage.from(bucket).remove([reservation.path]);
    return json({error:"Upload could not be verified; contact support"},503,headers);
   }
   return json({id:reservation.id,state:"quarantined",reused:false},201,headers);
  }
  // Download is exclusively authenticated; never mint bearer signed URLs.
  const id=address.searchParams.get("id");
  if(!uuid(id))return json({error:"Invalid attachment ID"},400,headers);
  const {data:a,error:err}=await admin.from("health_support_attachments")
    .select("id,ticket_id,owner_id,display_name,content_type,size_bytes,object_path,state,scanner_evidence_id")
    .eq("id",id).eq("ticket_id",ticket).maybeSingle();
  if(err||!a||a.state!=="cleared"||!a.scanner_evidence_id)
   return json({error:"Attachment is unavailable while quarantined"},403,headers);
  // Recheck permissions just before fetching the bytes.
  const again=await caller.rpc("can_access_health_support_attachment",{p_ticket:ticket,p_action:"download"});
  if(again.error||again.data!==true)return json({error:"Current session or ticket access denied"},403,headers);
  const download=await admin.storage.from(bucket).download(a.object_path);
  if(download.error||!download.data)throw Error("storage read");
  const audit=await admin.rpc("service_audit_health_support_download",{p_id:id,p_actor:actor});
  if(audit.error||audit.data!==true)return json({error:"Download authorization could not be confirmed"},403,headers);
  const safeName=a.display_name.replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,120);
  return new Response(download.data,{status:200,headers:{
   ...headers,"Content-Type":a.content_type,"Content-Disposition":'attachment; filename="'+safeName+'"',
   "X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'",
  }});
 }catch{
  return json({error:"Attachment operation failed securely. Please retry."},503,headers);
 }
});
