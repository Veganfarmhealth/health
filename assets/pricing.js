'use strict';
(function(root){
 const labels={
 consultation:'General consultation',emergency_consultation:'Emergency consultation',
 follow_up:'Follow-up consultation',vaccination:'Vaccination',deworming:'Deworming',
 blood_test:'Blood testing',xray:'X-ray',ultrasound:'Ultrasound',
 wound_dressing:'Wound dressing',minor_procedure:'Minor procedure',
 surgery:'Surgical procedure',sterilization:'Sterilization',
 dental:'Dental treatment',hospitalization:'Hospitalization per day',
 home_visit:'Home veterinary visit',transport:'Animal transport',
 large_animal_consultation:'Large-animal consultation',other:'Other service'};
 const currency=p=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(p/100);
 function price(entry,rescue=false){
  const r=rescue&&Number.isInteger(entry.rescuer_min_paise)&&Number.isInteger(entry.rescuer_max_paise);
  if(r)return{min:entry.rescuer_min_paise,max:entry.rescuer_max_paise,known:true,bounded:true,discount:true};
  const kind=entry.price_type;
  if(kind==='quote')return{min:null,max:null,known:false,bounded:false,discount:false};
  if(kind==='free')return{min:0,max:0,known:true,bounded:true,discount:false};
  if(kind==='fixed')return{min:entry.price_min_paise,max:entry.price_min_paise,known:true,bounded:true,discount:false};
  if(kind==='range')return{min:entry.price_min_paise,max:entry.price_max_paise,known:true,bounded:true,discount:false};
  if(kind==='from')return{min:entry.price_min_paise,max:null,known:true,bounded:false,discount:false};
  return{min:null,max:null,known:false,bounded:false,discount:false};
 }
 function display(entry,rescue=false){
  const p=price(entry,rescue);
  if(!p.known)return'Contact clinic for an estimate';
  if(p.min===0&&p.max===0)return'Free service (confirm eligibility and inclusions)';
  if(p.max===null)return'From '+currency(p.min)+' (upper total unknown)';
  if(p.min===p.max)return currency(p.min);
  return currency(p.min)+'–'+currency(p.max);
 }
 function estimate(entries,rescue=false){
  const amounts=entries.map(e=>price(e,rescue));
  const unknown=amounts.filter(x=>!x.known).length;
  const open=amounts.some(x=>x.known&&!x.bounded);
  const minimum=amounts.reduce((sum,x)=>sum+(x.min??0),0);
  const maximum=unknown||open?null:amounts.reduce((sum,x)=>sum+(x.max??0),0);
  return{minimum,maximum,unknown,open,complete:!unknown&&!open};
 }
 root.VFPricing={labels,currency,price,display,estimate};
})(globalThis);