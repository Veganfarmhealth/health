'use strict';
(function(g){
const statusLabels={
 requested:'Awaiting clinic confirmation',confirmed:'Confirmed by clinic',
 rejected:'Rejected by clinic',cancelled:'Cancelled',completed:'Completed',no_show:'No-show'
};
const ist=value=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST':'Not available';
const safe=s=>String(s??'').replace(/[\r\n\t]+/g,' ').trim();
function cardText(data){
 const a=data.appointment||data,clinic=data.clinic||{},name=data.customerName||'Not included';
 const status=statusLabels[a.status]||'Status unavailable';
 const lines=[
 'VEGANFARM HEALTH','VETERINARY APPOINTMENT • '+status.toUpperCase(),
 'Reference: '+safe(a.id),'Customer: '+safe(name),
 'Doctor / clinic: '+safe(clinic.doctor_details||clinic.name||'Clinic details unavailable'),
 'Address: '+safe([clinic.address,clinic.city,clinic.state,clinic.pin_code].filter(Boolean).join(', ')),
 'Animal: '+safe(a.animal_name),
 'Care: '+(a.rescue_case?'Street animal rescue · '+safe(a.rescue_species):'Pet care'),
 'Scheduled (IST): '+ist(a.requested_at),
 'Clinic confirmation: '+(a.status==='confirmed'||a.status==='completed'?'Confirmed':a.status==='requested'?'Not yet confirmed':'Check status'),
 'Estimated consultation: '+safe(data.feeLabel||'Contact clinic for latest estimate'),
 'Booking fee: ₹0 · Advance: ₹0 · Platform fee: ₹0',
 'Treatment and consultation charges are payable directly to the clinic.',
 'All prices are indicative and must be confirmed by the clinic.'
 ];
 if(a.reschedule_target_slot_id)lines.push('Rescheduling: request pending clinic decision. Current time remains reserved.');
 if(data.includeReason&&a.reason)lines.push('Visit reason: '+safe(a.reason));
 return lines.join('\n');
}
function shareText(data){
 const a=data.appointment||data,clinic=data.clinic||{};
 return [
 'Veganfarm Health appointment '+safe(a.id),
 'Status: '+(statusLabels[a.status]||'Status unavailable'),
 'Clinic: '+safe(clinic.name||'Veterinary clinic'),
 'Date/time: '+ist(a.requested_at),
 'Booking fee: ₹0. Consultation and treatment paid directly to the clinic.',
 'This message is shared manually by the customer. A pending request is not a confirmed appointment.'
 ].join('\n');
}
function downloadText(data){
 const content=cardText(data);
 const blob=new Blob([content],{type:'text/plain;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 const anchor=document.createElement('a');
 anchor.href=url;anchor.download='Veganfarm-Appointment-'+safe((data.appointment||data).id).slice(0,36)+'.txt';
 document.body.append(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(url);
}
function printCard(data){
 const panel=document.createElement('section');
 panel.className='vf-print-card';panel.setAttribute('role','document');
 panel.style.cssText='white-space:pre-wrap;border:2px solid #c3a163;border-radius:18px;padding:24px;max-width:720px;margin:18px auto;color:#123d30;background:white;font:15px/1.7 system-ui';
 panel.textContent=cardText(data);
 document.body.append(panel);
 const style=document.createElement('style');style.textContent='@media print{body>*:not(.vf-print-card){display:none!important}body .vf-print-card{display:block!important;page-break-inside:avoid;border:2px solid #c3a163!important;margin:0}}';
 document.head.append(style);
 const cleanup=()=>{panel.remove();style.remove();window.removeEventListener('afterprint',cleanup);};
 window.addEventListener('afterprint',cleanup,{once:true});
 window.print();
}
function whatsapp(data){
 const message=shareText(data);
 window.open('https://wa.me/?text='+encodeURIComponent(message),'_blank','noopener,noreferrer');
}
g.VFAppointment={statusLabels,ist,cardText,shareText,downloadText,printCard,whatsapp};
})(globalThis);