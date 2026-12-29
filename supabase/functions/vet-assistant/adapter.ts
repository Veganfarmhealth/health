// Secure provider-independent veterinary inference contract. Disabled until a
// vetted, authorized zero-cost inference adapter is configured and clinically reviewed.
// Supabase Edge Functions run this server-side; never ship provider credentials to clients.
const SUPPORTED = new Set(["Dog","Cat","Cow","Buffalo","Goat","Bird","Horse","Other"]);
const LANG = new Set(["en","hi","hinglish"]);
const DANGER = /(?:struggl\w* to breath|difficult\w* breath|cannot breath|can't breath|not breath|seizur|unconscious|collaps|heavy bleed|severe bleed|poison|toxi\w*|hit by (?:car|vehicle|truck)|road accident|unable to urin|bloated abdomen|chok\w*|सांस नहीं|साँस नहीं|सांस लेने|बेहोश|दौरा|जहर|ज़हर|खून बह|saans nahi|saans lene|behosh|zeher|zahar|khoon bah)/i;
const PROHIBITED = /(?:\b(?:mg|ml|tablet|capsule|dose|dosage|prescri(?:be|ption)|antibiotic|painkiller)\b|(?:मिलीग्राम|खुराक|दवा लिख))/i;
export type Intake = {species:string;language:string;message:string;consent:boolean;turns?: Array<{role:"user"|"assistant";content:string}>};
export type Result = {status:"unavailable"|"emergency"|"ready";message:string;emergency:boolean};
export function validate(value:unknown):Intake {
  if (!value || typeof value!=="object" || Array.isArray(value)) throw new Error("Invalid request");
  const v=value as Record<string,unknown>;
  if (!SUPPORTED.has(v.species as string)||!LANG.has(v.language as string)
    ||typeof v.message!=="string"||v.message.trim().length<3||v.message.length>1800
    ||v.consent!==true) throw new Error("Invalid intake or missing AI consent");
  if (v.turns!==undefined && (!Array.isArray(v.turns)||v.turns.length>8))throw new Error("Conversation limit");
  for(const turn of (v.turns||[]) as unknown[]){
    if(!turn||typeof turn!=="object")throw new Error("Invalid turn");
    const t=turn as Record<string,unknown>;
    if((t.role!=="user"&&t.role!=="assistant")||typeof t.content!=="string"||t.content.length>1800)throw new Error("Invalid turn");
  }
  return v as Intake;
}
export function triage(v:Intake):Result {
  if (DANGER.test(v.message)||v.turns?.some(t=>t.role==="user"&&DANGER.test(t.content))) return {
    status:"emergency",emergency:true,message:v.language==="hi"?"आपात स्थिति संभव है। तुरंत पशु चिकित्सक से संपर्क करें।":"Possible emergency. Contact a veterinarian immediately; do not wait for an online response."
  };
  return {status:"unavailable",emergency:false,message:v.language==="hi"?
   "AI उपलब्ध नहीं है। नियम-आधारित मार्गदर्शन का उपयोग करें और पशु चिकित्सक से संपर्क करें।":
   "Genuine AI inference is disabled. Use the rules-based guidance and contact a veterinarian."};
}
export function vetSafeResponse(text:string):string {
 if(typeof text!=="string"||text.length>1600||PROHIBITED.test(text))throw new Error("Unreviewed clinical recommendation blocked");
 return text;
}
// Adapter contract for future approved services. Must never directly send patient names,
// GPS coordinates or account identifiers to a provider.
export interface InferenceAdapter {infer(input:{species:string;language:string;message:string;turns:Array<{role:"user"|"assistant";content:string}>}):Promise<string>}
export async function respond(v:Intake,adapter?:InferenceAdapter):Promise<Result> {
 const first=triage(v);
 if(first.emergency||!adapter)return first;
 try {
   const text=await adapter.infer({species:v.species,language:v.language,message:v.message,turns:v.turns||[]});
   return {status:"ready",emergency:false,message:vetSafeResponse(text)};
 }catch{return first;}
}
