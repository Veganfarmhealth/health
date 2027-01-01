import {validate,respond} from "./adapter.ts";
// Disabled-by-default authenticated inference boundary; not deployed to production.
// Do not log patient descriptions, JWTs or user identifiers.
const baseHeaders={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
// Cap actual request-stream bytes before buffering or decoding JSON. A declared
// Content-Length is optional and cannot be trusted as the sole resource limit.
async function boundedText(request:Request,limit:number):Promise<
 {kind:"ok";text:string}|{kind:"too_large"}|{kind:"invalid"}
>{
 if(!request.body)return {kind:"invalid"};
 const reader=request.body.getReader(),chunks:Uint8Array[]=[];let total=0;
 try{
  while(true){
   const part=await reader.read();if(part.done)break;
   total+=part.value.byteLength;
   if(total>limit){void reader.cancel().catch(()=>{});return {kind:"too_large"};}
   chunks.push(part.value);
  }
 }catch{return {kind:"invalid"};}
 const bytes=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 try{return {kind:"ok",text:new TextDecoder("utf-8",{fatal:true}).decode(bytes)};}
 catch{return {kind:"invalid"};}
}

function json(status:number,payload:unknown,cors:Record<string,string>={}){
 return new Response(JSON.stringify(payload),{status,headers:{...baseHeaders,...cors}});
}
Deno.serve(async request=>{
 const origin=request.headers.get("origin");
 const allowed=(Deno.env.get("VFH_AI_ALLOWED_ORIGINS")||"").split(",").map(s=>s.trim()).filter(Boolean);
 const validOrigin=Boolean(origin&&allowed.includes(origin));
 const cors=validOrigin?{
  "Access-Control-Allow-Origin":origin!,
  "Access-Control-Allow-Methods":"POST, OPTIONS",
  "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
  "Access-Control-Max-Age":"300",
  "Vary":"Origin"
 }:{"Vary":"Origin"};
 if(origin&&!validOrigin)return json(403,{error:"Origin is not authorized"});
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(request.method!=="POST")return json(405,{error:"Method not allowed"},cors);
 const authorization=request.headers.get("authorization")||"";
 if(!/^Bearer\s+[^\s]+$/i.test(authorization))return json(401,{error:"Authentication required"},cors);
 // Enforce the actual byte limit while streaming; never call request.text() on an
 // unbounded body and only then inspect its size.
 const bounded=await boundedText(request,12000);
 if(bounded.kind==="too_large")return json(413,{error:"Payload too large"},cors);
 if(bounded.kind!=="ok")return json(400,{error:"Unreadable or invalid UTF-8 request"},cors);
 const raw=bounded.text;
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_ANON_KEY");
 if(!url||!key)return json(503,{error:"Service unavailable"},cors);
 let authenticated=false;
 try {
  const verify=await fetch(url+"/auth/v1/user",{headers:{apikey:key,Authorization:authorization},signal:AbortSignal.timeout(5000)});
  if(verify.ok){const user=await verify.json();authenticated=typeof user.id==="string"&&user.id.length>0;}
 }catch{return json(503,{error:"Authentication verification unavailable"},cors);}
 if(!authenticated)return json(401,{error:"Invalid session"},cors);
 let intake;
 try{intake=validate(JSON.parse(raw));}catch{return json(400,{error:"Invalid intake, consent or conversation length"},cors);}
 // Persistent, atomic rate limiting by Supabase user. Never trust a client-supplied quota.
 // This RPC stores counter aggregates only, not prompts, medical data, IPs or JWTs.
 let rateResponse:Response;
 try{
  rateResponse=await fetch(url+"/rest/v1/rpc/vfh_ai_consume_quota",{
   method:"POST",
   headers:{apikey:key,Authorization:authorization,"Content-Type":"application/json"},
   body:"{}",signal:AbortSignal.timeout(5000)
  });
 }catch{return json(503,{error:"AI request controls unavailable"},cors);}
 if(!rateResponse.ok){
  let limited=false;
  try{const body=await rateResponse.json();limited=typeof body.message==="string"&&body.message.includes("AI request quota exceeded");}catch{}
  return json(limited?429:503,{error:limited?"Request limit reached. Try again later.":"AI request controls unavailable"},cors);
 }
 // No model adapter is connected without an explicitly approved provider and clinical review.
 const reply=await respond(intake);
 return json(200,{...reply,inference:"disabled",clinical_review_required:true},cors);
});
