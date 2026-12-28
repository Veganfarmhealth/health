// B-09 staged, independent professional verification. Never auto-grant clinic roles.
const stages=[
 ["identity","Identity confirmation"],["registration","Veterinary registration"],
 ["qualifications","Professional qualifications"],["clinic","Verified clinic affiliation"],
];
const node=(tag,value)=>{const n=document.createElement(tag);n.textContent=String(value);return n};
function cardStyle(el){el.style.cssText="border:1px solid #d5e1d9;border-radius:12px;padding:clamp(12px,2vw,18px);margin:12px 0;background:#fff;overflow-wrap:anywhere";}
export async function renderProfessionalStages({db,applicationId,target,admin=false}){
 const run=crypto.randomUUID();target.dataset.verificationRun=run;
 target.replaceChildren();
 const status=node("p","Loading independent verification stages…");
 status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 target.append(status);
 const safe=()=>target.dataset.verificationRun===run;
 try{
  const rpc=admin?"admin_professional_verification_stages":"my_professional_verification_stages";
  const {data,error}=await db.rpc(rpc,{p_application:applicationId});
  if(!safe())return;
  if(error||!Array.isArray(data))throw Error("Unable to retrieve current verification stage information.");
  target.replaceChildren();status.textContent="Application review and professional activation are separate.";
  target.append(status);
  for(const [stage,label]of stages){
   const s=data.find(x=>x.stage===stage)||{stage,state:"not_reviewed"};
   const card=node("section","");card.dataset.verificationStage=stage;cardStyle(card);
   card.append(node("h4",label),node("p","Current review status: "+s.state.replaceAll("_"," ")));
   if(admin){
    if(s.reviewed_by)card.append(node("small","Last reviewed by authorized account "+s.reviewed_by+" at "+new Date(s.reviewed_at).toLocaleString("en-IN")));
    if(s.evidence_reference)card.append(node("p","Private evidence reference: "+s.evidence_reference));
    if(s.private_reason)card.append(node("p","Private reviewer note: "+s.private_reason));
    const form=node("form","");form.style.cssText="display:grid;gap:8px;margin-top:12px";
    const selection=node("select","");selection.setAttribute("aria-label",label+" review decision");selection.style.cssText="width:100%;padding:12px;border:1px solid #9db6a2;border-radius:9px;background:white";
    for(const option of ["under_review","needs_evidence","verified","rejected"]){
     const o=node("option",option.replaceAll("_"," "));o.value=option;selection.append(o);
    }
    selection.value=s.state==="not_reviewed"?"under_review":s.state;
    const evidence=node("input","");evidence.type="text";evidence.maxLength=240;
    evidence.placeholder="Private verification source/reference (mandatory when verified)";
    evidence.setAttribute("aria-label",label+" independent evidence reference");
    evidence.style.cssText="width:100%;padding:12px;border:1px solid #9db6a2;border-radius:9px";
    const reason=node("textarea","");reason.required=true;reason.minLength=15;reason.maxLength=2000;
    reason.placeholder="Independent review rationale (minimum 15 characters). No fabricated credential checks.";
    reason.setAttribute("aria-label",label+" private reviewer rationale");
    reason.style.cssText="width:100%;min-height:90px;padding:12px;border:1px solid #9db6a2;border-radius:9px";
    const button=node("button","Record independent stage decision");button.type="submit";
    button.style.cssText="padding:12px;min-height:44px;border:0;border-radius:9px;background:#153d30;color:white;font:inherit";
    const feedback=node("p","");feedback.setAttribute("role","status");feedback.setAttribute("aria-live","polite");
    form.append(selection,evidence,reason,button,feedback);
    form.onsubmit=async ev=>{
     ev.preventDefault();if(!safe())return;
     const choice=selection.value,why=reason.value.trim(),ref=evidence.value.trim();
     if(why.length<15){feedback.textContent="Provide a detailed private reason.";return}
     if(choice==="verified"&&ref.length<20){feedback.textContent="Verified decisions require a real independent evidence reference of at least 20 characters.";return}
     if(!confirm("Record an independent "+label+" review state of "+choice+"? This does not activate access."))return;
     button.disabled=true;feedback.textContent="Validating current permissions and recording audit…";
     try{
      const user=await db.auth.getUser();
      if(user.error||!user.data.user)throw Error("Administrator session expired.");
      const gate=await db.rpc("check_health_admin");
      if(gate.error||gate.data!==true)throw Error("Administrator authorization revoked.");
      const result=await db.rpc("record_professional_verification_stage",{
       p_application:applicationId,p_stage:stage,p_state:choice,p_evidence:ref,p_reason:why,
      });
      if(result.error||result.data!==true)throw Error(result.error?.message||"Independent verification decision rejected.");
      if(safe())await renderProfessionalStages({db,applicationId,target,admin});
     }catch(err){if(safe()){feedback.textContent=err.message||"Review failed.";button.disabled=false}}
    };
    card.append(form);
   }else if(s.state==="needs_evidence")card.append(node("p","Additional private evidence or corrections have been requested. Contact the reviewer using the authorized onboarding process."));
   else if(s.state==="verified")card.append(node("p","This individual review step is recorded as verified; clinic access still requires a separate authorized invitation and acceptance."));
   target.append(card);
  }
  target.append(node("p","These recorded stages never automatically approve an application, create clinic membership, verify a public listing, or restore revoked access."));
 }catch(err){if(safe())status.textContent=err.message||"Verification status unavailable.";}
}
