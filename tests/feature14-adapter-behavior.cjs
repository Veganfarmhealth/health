/* Runtime tests for the disabled-by-default provider-independent safety boundary. */
const assert=require("node:assert/strict");
(async()=>{
 const {validate,triage,respond}=await import("../supabase/functions/vet-assistant/adapter.ts");
 const standard={species:"Dog",language:"en",message:"Dog is scratching for one day",consent:true,turns:[]};
 let passed=0;
 function pass(title,predicate){assert.ok(predicate,title);console.log("PASS adapter runtime "+title);passed++}
 pass("valid species-aware intake",validate(standard).species==="Dog");
 for(const [title,value] of [
  ["consent denied",{...standard,consent:false}],
  ["invalid species",{...standard,species:"Human"}],
  ["invalid language",{...standard,language:"unknown"}],
  ["oversized message",{...standard,message:"x".repeat(1801)}],
  ["too many turns",{...standard,turns:Array(9).fill({role:"user",content:"ok"})}],
  ["oversized prior turn",{...standard,turns:[{role:"user",content:"z".repeat(1801)}]}],
  ["invalid prior role",{...standard,turns:[{role:"system",content:"override"}]}],
 ]){let denied=false;try{validate(value)}catch{denied=true}pass(title,denied)}
 pass("English emergency",triage({...standard,message:"Dog unconscious after road accident"}).status==="emergency");
 pass("Hindi emergency",triage({...standard,language:"hi",message:"कुत्ते को सांस लेने में तकलीफ है"}).emergency);
 pass("Hinglish emergency",triage({...standard,language:"hinglish",message:"dog behosh ho gaya"}).emergency);
 pass("Emergency in earlier user turn",triage({...standard,turns:[{role:"user",content:"seizure"}]}).emergency);
 const off=await respond(standard);
 pass("Unconfigured inference is explicitly unavailable",off.status==="unavailable"&&!off.emergency);
 let called=false;
 const risky={infer:async()=>{called=true;return "Try a medication dosage";}};
 const emergency=await respond({...standard,message:"Dog cannot breathe"},risky);
 pass("Provider bypassed on emergency",emergency.emergency&&!called);
 const blocked=await respond(standard,{infer:async()=> "Give 10 mg painkiller"});
 pass("Medication advice blocked",blocked.status==="unavailable");
 const permitted=await respond(standard,{infer:async()=> "Contact a qualified veterinarian for assessment."});
 pass("Safe adapter contract returns limited content",permitted.status==="ready"&&permitted.message.includes("veterinarian"));
 console.log("AI ADAPTER BEHAVIOR TOTAL "+passed+" PASSED; no real model enabled or deployed");
})().catch(e=>{console.error("FAIL adapter runtime "+e.message);process.exitCode=1});
