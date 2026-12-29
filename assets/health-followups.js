/* Feature 14: adaptive RULE-BASED veterinary intake, not a generative AI model.
   No network calls, audio storage, diagnosis or medication. */
(function(root){
 'use strict';
 const dangerous=/(?:struggl\w* to breath|difficult\w* breath|cannot breath|can't breath|not breath|seizur|unconscious|collaps|heavy bleed|severe bleed|poison|toxi\w*|hit by (?:car|vehicle|truck)|road accident|unable to urin|bloated abdomen|chok\w*|सांस नहीं|साँस नहीं|सांस लेने|बेहोश|दौरा|जहर|ज़हर|खून बह|saans nahi|saans lene|behosh|zeher|zahar|khoon bah)/i;
 const pattern={
  injury:/(?:injur|wound|fractur|broken|bleed|accident|hit by|fell|limp|कट|चोट|घाव|हड्डी|टक्कर|चोट लगी|chot|ghav|haddi|thokar)/i,
  digestive:/(?:vomit|diarrh|stomach|not eating|not drinking|उल्टी|दस्त|खाना नहीं|पानी नहीं|ulti|dast|khana nahi|pani nahi)/i,
  skin:/(?:itch|rash|skin|hair loss|खुजली|त्वचा|khujli)/i,
  eye:/(?:eye|eyes|आंख|आँख|aankh)/i
 };
 const prompts={
  breathing:{
   en:'Is the animal breathing normally right now?',
   hi:'क्या जानवर इस समय सामान्य रूप से सांस ले रहा है?',
   hinglish:'Kya animal abhi normally saans le raha hai?',
   options:[['normal','Breathing normally','सांस सामान्य है','Saans normal hai'],['abnormal','Struggling to breathe','सांस लेने में परेशानी','Saans lene mein dikkat'],['unsure','Not sure','पता नहीं','Pata nahi']]},
  accident:{
   en:'Was the animal hit by a vehicle or involved in a serious fall?',
   hi:'क्या जानवर को वाहन से चोट लगी है या वह ऊँचाई से गिरा है?',
   hinglish:'Kya animal ko vehicle se chot lagi ya woh height se gira?',
   options:[['yes','Yes','हाँ','Haan'],['no','No','नहीं','Nahi'],['unsure','Not sure','पता नहीं','Pata nahi']]},
  hydration:{
   en:'Can the animal drink water and keep it down?',
   hi:'क्या जानवर पानी पी पा रहा है और उसे रोक पा रहा है?',
   hinglish:'Kya animal pani pee kar rok pa raha hai?',
   options:[['yes','Yes','हाँ','Haan'],['no','No','नहीं','Nahi'],['unsure','Not sure','पता नहीं','Pata nahi']]},
  mobility:{
   en:'Can the animal stand and move normally?',
   hi:'क्या जानवर खड़ा हो पा रहा है और सामान्य रूप से चल पा रहा है?',
   hinglish:'Kya animal khada ho aur normally chal pa raha hai?',
   options:[['yes','Yes','हाँ','Haan'],['no','No','नहीं','Nahi'],['unsure','Not sure','पता नहीं','Pata nahi']]},
  duration:{
   en:'How long have you noticed these symptoms?',
   hi:'ये लक्षण कितने समय से दिखाई दे रहे हैं?',
   hinglish:'Ye symptoms kitne time se hain?',
   options:[['today','Started today','आज शुरू हुए','Aaj shuru hue'],['longer','More than a day','एक दिन से अधिक','Ek din se zyada'],['unsure','Not sure','पता नहीं','Pata nahi']]},
  appetite:{
   en:'Is the animal eating and drinking normally?',
   hi:'क्या जानवर सामान्य रूप से खा-पी रहा है?',
   hinglish:'Kya animal normally kha pee raha hai?',
   options:[['yes','Yes','हाँ','Haan'],['no','No','नहीं','Nahi'],['unsure','Not sure','पता नहीं','Pata nahi']]},
  age:{
   en:'Which approximate age group best describes the animal?',
   hi:'जानवर लगभग किस आयु वर्ग का है?',
   hinglish:'Animal ki approximate age kya hai?',
   options:[['young','Very young','बहुत कम उम्र','Bahut chhota'],['adult','Adult','वयस्क','Adult'],['senior','Older animal','बुजुर्ग जानवर','Senior'],['unsure','Not sure','पता नहीं','Pata nahi']]}
 };
 const label={
  en:{title:'Guided follow-up questions',start:'Ask relevant follow-up questions',next:'Record answer',done:'Initial questions complete. Review the answers and contact a qualified veterinarian. This is rules-based guidance, not an AI diagnosis.',emergency:'Possible emergency warning sign. Contact a veterinary emergency service immediately. Do not wait to finish this questionnaire or search for a clinic.',none:'First describe symptoms in the field above.',norecord:'Answers stay on this page and are not saved unless you separately opt in to symptom history.',urgelink:'Public emergency guidance'},
  hi:{title:'अगले ज़रूरी सवाल',start:'लक्षणों के अनुसार सवाल पूछें',next:'जवाब दर्ज करें',done:'शुरुआती सवाल पूरे हुए। पशु चिकित्सक से संपर्क करें। यह नियम-आधारित जानकारी है, AI निदान नहीं।',emergency:'आपात स्थिति संभव है। तुरंत पशु चिकित्सक की सहायता लें। सवाल या खोज पूरी होने का इंतज़ार न करें।',none:'पहले ऊपर जानवर के लक्षण लिखें।',norecord:'जवाब इस पेज पर रहते हैं। अलग से सहमति के बिना सेव नहीं होते।',urgelink:'सार्वजनिक आपातकालीन मार्गदर्शन'},
  hinglish:{title:'Aage ke zaroori sawaal',start:'Symptoms ke hisaab se sawaal poochhein',next:'Jawab save karein',done:'Initial sawaal complete. Qualified vet se baat karein. Yeh rules-based guidance hai, AI diagnosis nahi.',emergency:'Emergency ho sakti hai. Turant veterinary help lein. Questionnaire ya clinic search ka wait na karein.',none:'Pehle upar symptoms likhein.',norecord:'Jawab page par rehte hain. Alag consent ke bina save nahi hote.',urgelink:'Public emergency guidance'}
 };
 function language(text,selected){
  if(selected==='hi'||selected==='en'||selected==='hinglish')return selected;
  if(/[\u0900-\u097F]/.test(text))return 'hi';
  if(/\b(?:saans|chot|ghav|khana|pani|ulti|dast|bhai|nahi|hai|ho raha|kaise)\b/i.test(text))return 'hinglish';
  return 'en';
 }
 function create(text,species,mode='auto'){
  const clean=String(text||'').trim().slice(0,2000),lang=language(clean,mode);
  const needs=Object.fromEntries(Object.entries(pattern).map(([k,re])=>[k,re.test(clean)]));
  const queue=['breathing',...(needs.injury?['accident','mobility']:[]),...(needs.digestive?['hydration']:[]),...(needs.skin||needs.eye?['appetite']:[]),'duration','age'];
  return {text:clean,species:String(species||'Other'),lang,urgent:dangerous.test(clean),needs,
   queue:[...new Set(queue)].slice(0,5),answers:{},i:0};
 }
 function question(state){return state.urgent?null:prompts[state.queue[state.i]]||null}
 function answer(state,value){
  const id=state.queue[state.i];const q=prompts[id];if(!q||!q.options.some(o=>o[0]===value))throw Error('Invalid follow-up answer');
  state.answers[id]=value;state.i++;
  if((id==='breathing'&&value==='abnormal')||(id==='accident'&&value==='yes')||
     (id==='hydration'&&value==='no')||(id==='mobility'&&value==='no'))state.urgent=true;
  return state;
 }
 const api={create,question,answer,prompts,label,language};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 root.VFHealthFollowups=api;
 if(!root.document)return;
 const doc=root.document;
 function el(id){return doc.getElementById(id)}
 function init(){
  if(!el('guidedStart'))return;
  let state=null;
  const choices=el('guidedChoices'),log=el('guidedLog'),alertBox=el('guidedEmergency');
  function append(text,who){const p=doc.createElement('p');p.className='guided-bubble '+who;p.textContent=text;log.append(p)}
  function emergency(){
   alertBox.hidden=false;alertBox.textContent=label[state.lang].emergency+' ';
   const a=doc.createElement('a');a.href='emergency.html';a.textContent=label[state.lang].urgelink;alertBox.append(a);
   el('urgent').value='yes';
  }
  function show(){
   choices.replaceChildren();
   if(state.urgent){emergency();return}
   const q=question(state);
   if(!q){append(label[state.lang].done,'assistant');return}
   append(q[state.lang],'assistant');
   const select=doc.createElement('select');select.setAttribute('aria-label',q[state.lang]);
   for(const opt of q.options){const o=doc.createElement('option');o.value=opt[0];o.textContent=opt[state.lang==='en'?1:state.lang==='hi'?2:3];select.append(o)}
   const btn=doc.createElement('button');btn.type='button';btn.textContent=label[state.lang].next;
   btn.onclick=()=>{
    const chosen=q.options.find(o=>o[0]===select.value);
    append(chosen[state.lang==='en'?1:state.lang==='hi'?2:3],'user');
    const id=state.queue[state.i];answer(state,select.value);
    if(id==='duration')el('duration').value=select.value==='unsure'?'unknown':select.value;
    if(id==='mobility'&&select.value==='no')el('worse').value='yes';
    if(id==='hydration'&&select.value==='no')el('worse').value='yes';
    choices.replaceChildren();show();
   };
   choices.append(select,btn);
  }
  el('guidedStart').onclick=()=>{
   const description=el('symptoms').value;
   state=create(description,el('species').value,el('guidedLanguage').value);
   log.replaceChildren();choices.replaceChildren();alertBox.hidden=true;alertBox.replaceChildren();
   if(!state.text){append(label[state.lang].none,'assistant');return}
   append(state.text,'user');
   append(label[state.lang].norecord,'assistant');
   show();
  };
 }
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',init,{once:true});else init();
})(typeof window!=='undefined'?window:globalThis);
