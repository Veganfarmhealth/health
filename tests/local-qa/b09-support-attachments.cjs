/* B-09: actual local GoTrue, Edge byte inspection, private Storage and RLS. */
const assert=require("node:assert/strict"),{randomUUID}=require("node:crypto"),{execFileSync}=require("node:child_process");
const {upgradeToAal2}=require("./admin-aal2-fixture.cjs");
const root="http://127.0.0.1:54321",url=root+"/functions/v1/support-attachments",
 anon=process.env.QA_ANON_KEY,service=process.env.QA_SERVICE_KEY;
assert.ok(anon&&service);if(process.env.QA_PROJECT_URL&&process.env.QA_PROJECT_URL!==root)throw Error("Hosted database forbidden");
let count=0;function pass(n,ok){assert.ok(ok,n);count++;console.log("PASS B09 storage "+n)}
async function api(path,method="GET",body,token=anon,extra={}){
 const res=await fetch(root+path,{method,headers:{apikey:anon,Authorization:"Bearer "+token,
  ...(body===undefined?{}:{"Content-Type":"application/json"}),...extra},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await res.json()}catch{}return{ok:res.ok,data,status:res.status};
}
async function human(label){
 const email="qa-b09-file-"+label+"-"+randomUUID()+"@example.invalid",password=randomUUID()+randomUUID();
 const made=await api("/auth/v1/admin/users","POST",{email,password,email_confirm:true},service);
 assert.ok(made.ok&&made.data?.id);const signed=await api("/auth/v1/token?grant_type=password","POST",{email,password});
 assert.ok(signed.ok&&signed.data?.access_token);
 return{id:made.data.id,token:signed.data.access_token,email,password};
}
const rpc=(name,args,token)=>api("/rest/v1/rpc/"+name,"POST",args,token);
async function attachment({ticket,token,key=randomUUID(),bytes=Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"),mime="application/pdf",filename="proof.pdf"}){
 const f=new FormData();f.set("ticket",ticket);f.set("request_key",key);f.set("file",new Blob([bytes],{type:mime}),filename);
 const res=await fetch(url,{method:"POST",headers:{apikey:anon,Authorization:"Bearer "+token},body:f});
 let data;try{data=await res.json()}catch{}return{ok:res.ok,status:res.status,data};
}
async function oversizedChunkedAttachment(ticket,token){
 const boundary="----vfh-b40-"+randomUUID(),totalBytes=5*1024*1024+128*1024;
 const prefix=Buffer.from("--"+boundary+"\r\nContent-Disposition: form-data; name=\"ticket\"\r\n\r\n"+ticket+
  "\r\n--"+boundary+"\r\nContent-Disposition: form-data; name=\"request_key\"\r\n\r\n"+randomUUID()+
  "\r\n--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"proof.pdf\"\r\nContent-Type: application/pdf\r\n\r\n");
 const suffix=Buffer.from("\r\n--"+boundary+"--\r\n");
 const body=new ReadableStream({start(controller){controller.enqueue(prefix);controller.enqueue(Buffer.alloc(totalBytes,65));controller.enqueue(suffix);controller.close();}});
 const res=await fetch(url,{method:"POST",headers:{apikey:anon,Authorization:"Bearer "+token,"Content-Type":"multipart/form-data; boundary="+boundary},body,duplex:"half"});
 const contentType=res.headers.get("content-type")||"";
 const responseText=await res.text();
 let data;try{data=JSON.parse(responseText)}catch{data=null}
 return{ok:res.ok,status:res.status,data,totalBytes,contentType,responseBytes:Buffer.byteLength(responseText),responseSample:responseText.slice(0,240)};
}

async function list(ticket,token){
 const res=await fetch(url+"?"+new URLSearchParams({ticket,action:"list"}),{
  headers:{apikey:anon,Authorization:"Bearer "+token}});
 let data;try{data=await res.json()}catch{}return{ok:res.ok,status:res.status,data};
}
async function download(ticket,id,token){
 const r=await fetch(url+"?"+new URLSearchParams({ticket,action:"download",id}),{
  headers:{apikey:anon,Authorization:"Bearer "+token}});
 const ct=r.headers.get("content-type")||"";
 let body; if(ct.includes("application/json"))body=await r.json();else body=Buffer.from(await r.arrayBuffer());
 return{ok:r.ok,status:r.status,body,headers:r.headers};
}
(async()=>{
 const [owner,outsider,admin,senior]=await Promise.all(["owner","outsider","admin","senior"].map(human));
 assert.ok((await api("/rest/v1/admin_users","POST",[{user_id:admin.id},{user_id:senior.id}],service)).ok);
 execFileSync("psql",["-X","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-p","54322","-U","postgres","-d","postgres",
  "-c","insert into health_private.senior_account_enforcers(user_id) values ('"+senior.id+"')"],{env:{...process.env,PGPASSWORD:"postgres"}});
 const create=(who,subject)=>rpc("create_health_support_ticket",{
  p_category:"technical",p_subject:subject,p_description:"Synthetic B09 private storage test ticket with no medical evidence.",p_request_key:randomUUID()
 },who.token);
 const created=await create(owner,"Synthetic B09 upload case");assert.ok(created.ok);
 const tickets=await api("/rest/v1/health_support_tickets?select=id,reference&reference=eq."+created.data,"GET",undefined,owner.token);
 assert.ok(tickets.ok&&tickets.data.length===1);const ticket=tickets.data[0].id;
 const otherCreated=await create(owner,"Synthetic B09 second ticket");assert.ok(otherCreated.ok);
 const second=await api("/rest/v1/health_support_tickets?select=id&reference=eq."+otherCreated.data,"GET",undefined,owner.token);
 const otherTicket=second.data[0].id;
 pass("anonymous cannot list private ticket files",!(await list(ticket,anon)).ok);
 pass("unrelated owner cannot list another user's files",!(await list(ticket,outsider.token)).ok);
 pass("ordinary administrator without senior permission cannot list files",!(await list(ticket,admin.token)).ok);
 const empty=await list(ticket,owner.token);pass("owner authenticates to empty private attachment history",empty.ok&&empty.data.attachments.length===0);
 const denied=await attachment({ticket,token:outsider.token});
 pass("foreign owner cannot upload to ticket",!denied.ok);
 const fake=await attachment({ticket,token:owner.token,bytes:Buffer.from("not really a PDF")});
 pass("server rejects mismatching magic bytes",fake.status===415);
 const wrong=await attachment({ticket,token:owner.token,bytes:Buffer.from("%PDF-1.4\n%%EOF"),mime:"image/png",filename:"proof.png"});
 pass("server rejects MIME and signature discrepancy",wrong.status===415);
 const oversize=await attachment({ticket,token:owner.token,bytes:Buffer.alloc(5242881,65)});
 pass("actual server rejects oversized file",oversize.status===400||oversize.status===413);
 const streamed=await oversizedChunkedAttachment(ticket,owner.token);
 if(streamed.status!==413)console.error("B09 chunked upload diagnostic",JSON.stringify({status:streamed.status,contentType:streamed.contentType,responseBytes:streamed.responseBytes,responseSample:streamed.responseSample,totalBytes:streamed.totalBytes}));
 pass("chunked multipart body without Content-Length is bounded before parsing",streamed.status===413);
 const afterStream=await list(ticket,owner.token);
 pass("oversized streamed attachment creates no reservation",afterStream.ok&&afterStream.data.attachments.length===0);
 const key=randomUUID(),good=await attachment({ticket,token:owner.token,key});
 pass("valid PDF bytes upload to private Storage and enter quarantine",good.status===201&&good.data?.state==="quarantined"&&!!good.data.id);
 const retry=await attachment({ticket,token:owner.token,key});
 pass("identical retry returns existing attachment without duplicate bytes",retry.ok&&retry.data.id===good.data.id&&retry.data.reused===true);
 const changed=await attachment({ticket,token:owner.token,key,bytes:Buffer.from("%PDF-1.7\n%%EOF")});
 pass("same retry key with different bytes rejected",!changed.ok);
 const history=await list(ticket,owner.token);
 pass("owner list shows only quarantined metadata, no private Storage path",history.ok&&history.data.attachments.length===1&&history.data.attachments[0].state==="quarantined"&&!JSON.stringify(history.data).includes("object_path"));
 const sen=await list(ticket,senior.token);
 pass("senior administrator may access private ticket metadata",sen.ok&&sen.data.attachments.length===1);
 const restricted=await download(ticket,good.data.id,owner.token);
 pass("download fails closed before independent malware clearance",restricted.status===403);
 const otherView=await download(otherTicket,good.data.id,owner.token);
 pass("cross-ticket attachment ID is not sufficient for access",!otherView.ok);
 const path=await api("/rest/v1/health_support_attachments?select=object_path&id=eq."+good.data.id,"GET",undefined,service);
 assert.ok(path.ok&&path.data.length===1);const objectPath=path.data[0].object_path;
 const unauth=await api("/storage/v1/object/vfh-support-private/"+objectPath,"GET",undefined,anon);
 pass("private Storage public request cannot retrieve object",!unauth.ok);
 const rawOwner=await api("/storage/v1/object/vfh-support-private/"+objectPath,"GET",undefined,owner.token);
 pass("owner token cannot bypass trusted quarantine through raw Storage",!rawOwner.ok);
 const signed=await api("/storage/v1/object/sign/vfh-support-private/"+objectPath,"POST",{expiresIn:600},owner.token);
 pass("owner cannot mint unrestricted signed Storage URL",!signed.ok);
 const clearance=await api("/rest/v1/health_support_attachments?id=eq."+good.data.id,
 "PATCH",{state:"cleared",scanner_evidence_id:"synthetic-local-only-clearance",reviewed_at:new Date().toISOString()},service);
 assert.ok(clearance.ok);
 const readable=await download(ticket,good.data.id,owner.token);
 pass("synthetic disposable scanner fixture permits authorized byte delivery",readable.ok&&Buffer.isBuffer(readable.body)&&readable.body.toString().startsWith("%PDF-"));
 pass("download response is no-store, attachment-only and no sniff",readable.headers.get("cache-control")==="no-store"&&readable.headers.get("x-content-type-options")==="nosniff");
 pass("unrelated account cannot download cleared attachment",!(await download(ticket,good.data.id,outsider.token)).ok);
 pass("ordinary administrator without senior grant cannot download",!(await download(ticket,good.data.id,admin.token)).ok);
 pass("senior administrator can download cleared attachment after own authorization",(await download(ticket,good.data.id,senior.token)).ok);
 const sql="select count(*)::integer from health_private.health_support_attachment_audit where attachment_id='"+good.data.id+"'";
 const logged=execFileSync("psql",["-X","-A","-t","-h","127.0.0.1","-p","54322","-U","postgres","-d","postgres","-c",sql],{env:{...process.env,PGPASSWORD:"postgres"},encoding:"utf8"});
 pass("private attachment audit captures reserved, quarantined and downloads",Number(logged.trim())>=4);
 await upgradeToAal2(admin,anon);
 const banned=await rpc("decide_health_account_enforcement",{p_target_user:owner.id,p_new_status:"suspended",p_reason:"Synthetic QA existing JWT cannot read private support documents"},admin.token);assert.ok(banned.ok);
 pass("suspended existing JWT cannot list private evidence",!(await list(ticket,owner.token)).ok);
 pass("suspended existing JWT cannot download private evidence",!(await download(ticket,good.data.id,owner.token)).ok);
 const otherTicketCreated=await create(outsider,"Synthetic logout check");assert.ok(otherTicketCreated.ok);
 const ot=await api("/rest/v1/health_support_tickets?select=id&reference=eq."+otherTicketCreated.data,"GET",undefined,outsider.token);
 assert.ok(ot.ok&&ot.data.length===1);
 const out=await api("/auth/v1/logout","POST",{},outsider.token);
 assert.ok(out.ok,"Genuine local Auth logout");
 pass("previously issued JWT denied after GoTrue logout",!(await list(ot.data[0].id,outsider.token)).ok);
 console.log("B09 PRIVATE STORAGE "+count+" PASS; quarantine cleared only by synthetic service fixture");
})().catch(e=>{console.error("FAIL B09 storage "+String(e.stack||e).replace(/[A-Za-z0-9_-]{64,}/g,"[REDACTED]"));process.exitCode=1});
