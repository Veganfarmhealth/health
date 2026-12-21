import {validate,respond} from "./adapter.ts";
// Keep verify_jwt=true on deployment. No provider or API credentials are required
// for the default disabled inference path. Avoid logging symptom payloads or JWTs.
const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
function json(status:number,payload:unknown){return new Response(JSON.stringify(payload),{status,headers});}
Deno.serve(async request=>{
 if(request.method!=="POST")return json(405,{error:"Method not allowed"});
 const authorization=request.headers.get("authorization")||"";
 if(!/^Bearer\s+[^\s]+$/i.test(authorization))return json(401,{error:"Authentication required"});
 if(Number(request.headers.get("content-length")||0)>12000)return json(413,{error:"Payload too large"});
 const origin=request.headers.get("origin");
 // Only configured trusted origins may use browser CORS. Missing allowlist fails closed.
 const allowed=(Deno.env.get("VFH_AI_ALLOWED_ORIGINS")||"").split(",").map(x=>x.trim()).filter(Boolean);
 if(origin&&!allowed.includes(origin))return json(403,{error:"Origin is not authorized"});
 // Explicitly authenticate against Supabase Auth, not by decoding unverified JWT claims.
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_ANON_KEY");
 if(!url||!key)return json(503,{error:"Service unavailable"});
 let authenticated=false;
 try {
  const verify=await fetch(url+"/auth/v1/user",{headers:{apikey:key,Authorization:authorization},signal:AbortSignal.timeout(5000)});
  if(verify.ok){const user=await verify.json();authenticated=typeof user.id==="string"&&user.id.length>0;}
 }catch{return json(503,{error:"Authentication verification unavailable"});}
 if(!authenticated)return json(401,{error:"Invalid session"});
 let intake;
 try{intake=validate(await request.json());}catch{return json(400,{error:"Invalid intake, consent or conversation length"});}
 // Actual provider implementation is deliberately not wired, as no service has been
 // approved for genuine inference or clinical deployment.
 const reply=await respond(intake);
 return json(200,{...reply,inference:"disabled",clinical_review_required:true});
});
