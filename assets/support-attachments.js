// B-09 reusable attachment panel. The trusted Edge endpoint enforces
// current Auth, ticket scope, file magic bytes and quarantine.
export function mountSupportAttachments({db,ticket,target,notify=()=>{}}){
 target.replaceChildren();
 const section=document.createElement("section");
 section.className="vfh-attachments";
 section.style.cssText="border:1px solid #d2dfd7;border-radius:14px;background:#fff;padding:clamp(12px,3vw,20px);margin:18px 0;overflow-wrap:anywhere";
 const title=document.createElement("h3");title.textContent="Private support attachments";
 const guide=document.createElement("p");guide.textContent="PDF, JPEG or PNG only, up to 5 MiB per file. Files remain quarantined until independent safety screening. Never send unnecessary medical or identity documents.";
 guide.style.cssText="line-height:1.55;color:#526a59";
 const form=document.createElement("form");form.style.cssText="display:grid;gap:12px";
 const fileLabel=document.createElement("label");fileLabel.textContent="Choose a private file";
 fileLabel.style.cssText="display:grid;gap:7px";
 const input=document.createElement("input");input.type="file";input.accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
 input.style.cssText="width:100%;max-width:100%;min-width:0;font:inherit;padding:10px;border:1px solid #97b2a0;border-radius:9px";
 input.disabled=ticket.state==="closed";
 fileLabel.append(input);const button=document.createElement("button");button.type="submit";button.textContent="Upload to private support";
 button.disabled=ticket.state==="closed";button.style.cssText="min-height:44px;padding:12px;background:#153d30;color:#fff;border-radius:9px;border:0;font:inherit";
 const meter=document.createElement("progress");meter.max=100;meter.value=0;meter.style.width="100%";meter.hidden=true;
 const status=document.createElement("p");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 const history=document.createElement("ul");history.style.cssText="display:grid;gap:10px;list-style:none;margin:0;padding:0";
 form.append(fileLabel,button,meter);section.append(title,guide,form,status,history);target.append(section);
 let active=true,xhr=null,key=null,fileIdentity=null;
 const endpoint=db.supabaseUrl+"/functions/v1/support-attachments";
 const headers=async()=>{
  const user=await db.auth.getUser();if(user.error||!user.data.user)throw Error("Sign in again.");
  const session=await db.auth.getSession();if(session.error||!session.data.session?.access_token)throw Error("Session expired. Sign in again.");
  return {Authorization:"Bearer "+session.data.session.access_token,apikey:db.supabaseKey};
 };
 const say=message=>{if(active){status.textContent=message;notify(message)}};
 const load=async()=>{
  if(!active)return;
  history.replaceChildren();say("Loading private attachment history…");
  try{
   const auth=await headers();
   const res=await fetch(endpoint+"?"+new URLSearchParams({ticket:ticket.id,action:"list"}),{
    method:"GET",headers:auth,cache:"no-store"});
   const body=await res.json().catch(()=>null);
   if(!res.ok)throw Error(body?.error||"Attachment history unavailable");
   if(!active)return;
   const files=body?.attachments||[];
   if(!files.length){const li=document.createElement("li");li.textContent="No attachments for this ticket.";history.append(li)}
   for(const a of files){
    const li=document.createElement("li");
    li.style.cssText="padding:12px;border:1px solid #d8e5dc;border-radius:10px;display:grid;gap:7px";
    const name=document.createElement("strong");name.textContent=a.display_name;
    const meta=document.createElement("span");meta.textContent=(a.size_bytes/1024).toFixed(1)+" KiB · "+a.state;
    li.append(name,meta);
    if(a.state==="cleared"){
     const get=document.createElement("button");get.type="button";get.textContent="Secure download";
     get.style.cssText="min-height:44px;padding:10px;background:#153d30;color:#fff;border-radius:9px;border:0";
     get.onclick=async()=>{
      get.disabled=true;say("Rechecking your authorization…");
      try{
       const h=await headers();
       const res=await fetch(endpoint+"?"+new URLSearchParams({ticket:ticket.id,action:"download",id:a.id}),{
        method:"GET",headers:h,cache:"no-store"});
       if(!res.ok){const err=await res.json().catch(()=>null);throw Error(err?.error||"Download denied")}
       if(!active)return;
       const blob=await res.blob(),url=URL.createObjectURL(blob),link=document.createElement("a");
       link.href=url;link.download=a.display_name;link.style.display="none";
       document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),6000);
       say("Authorized download initiated.");
      }catch(err){say(err.message||"Download failed")}finally{if(active)get.disabled=false}
     };
     li.append(get);
    }else{
     const reason=document.createElement("small");reason.textContent=
      a.state==="quarantined"?"Download disabled until independent safety clearance.":
      a.state==="uploading"?"Upload being verified. Refresh to check status.":
      "File unavailable pending independent review.";
     li.append(reason);
    }
    history.append(li);
   }
   say(files.length+" private attachment(s) listed.");
  }catch(err){say(err.message||"Attachment history failed. Refresh and retry.")}
 };
 input.addEventListener("change",()=>{key=crypto.randomUUID();fileIdentity=input.files?.[0]||null;meter.hidden=true;meter.value=0});
 form.onsubmit=async event=>{
  event.preventDefault();if(!active||ticket.state==="closed")return;
  const file=input.files?.[0];if(!file){say("Choose a file first.");return}
  if(file.size<1||file.size>5242880){say("File must be between 1 byte and 5 MiB.");return}
  const suffix=file.name.toLowerCase().split(".").pop();
  if(!["pdf","png","jpg","jpeg"].includes(suffix)){say("Only PDF, JPEG and PNG attachments are supported.");return}
  if(file!==fileIdentity){key=crypto.randomUUID();fileIdentity=file}
  try{
   const h=await headers();button.disabled=true;input.disabled=true;meter.hidden=false;meter.value=0;
   const formData=new FormData();formData.append("ticket",ticket.id);formData.append("request_key",key);formData.append("file",file);
   xhr=new XMLHttpRequest();xhr.open("POST",endpoint);
   for(const [k,v]of Object.entries(h))xhr.setRequestHeader(k,v);
   xhr.upload.onprogress=ev=>{if(active&&ev.lengthComputable)meter.value=Math.min(100,Math.round(ev.loaded*100/ev.total))};
   xhr.onload=async()=>{
    if(!active)return;
    let body;try{body=JSON.parse(xhr.responseText)}catch{body=null}
    if(xhr.status===201||xhr.status===200){
     say("Upload received and quarantined. No malware clearance is claimed.");
     key=null;fileIdentity=null;input.value="";meter.value=100;
     await load();
    }else{say(body?.error||"Upload failed. Retry the same file safely.")}
    if(active){button.disabled=false;input.disabled=false}
   };
   xhr.onerror=()=>{if(active){say("Connection interrupted. Retry safely.");button.disabled=false;input.disabled=false}};
   xhr.onabort=()=>{if(active){say("Upload interrupted.");button.disabled=false;input.disabled=false}};
   xhr.send(formData);
  }catch(err){say(err.message||"Cannot upload");button.disabled=false;input.disabled=false}
 };
 void load();
 return ()=>{active=false;xhr?.abort();target.replaceChildren()};
}
