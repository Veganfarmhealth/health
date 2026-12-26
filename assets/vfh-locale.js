/* Veganfarm Health localized UI strings. Explicitly marked content only:
   never machine-translate clinical records, identities or user-provided text. */
(()=>{
'use strict';
const KEY='vf-language',LANGS=['en','hi','mr','gu'];
const dict={
language:['Language','भाषा','भाषा','ભાષા'],
back:['← Veganfarm Health','← वेगनफार्म हेल्थ','← वेगनफार्म हेल्थ','← વેગનફાર્મ હેલ્થ'],
supportTitle:['Customer Support Centre','ग्राहक सहायता केंद्र','ग्राहक सहाय्यता केंद्र','ગ્રાહક સહાય કેન્દ્ર'],
supportIntro:['Open a confidential support request, follow its status and reply directly.','गोपनीय सहायता अनुरोध दर्ज करें, उसकी स्थिति देखें और सीधे उत्तर दें।','गोपनीय सहाय्यता विनंती नोंदवा, स्थिती पाहा आणि थेट उत्तर द्या.','ખાનગી સહાય વિનંતી નોંધાવો, સ્થિતિ જુઓ અને સીધો જવાબ આપો.'],
urgent:['For urgent veterinary emergencies use public emergency guidance instead.','तत्काल पशु आपातकाल में सार्वजनिक आपातकालीन मार्गदर्शन देखें।','तातडीच्या पशुवैद्यकीय आपत्कालीन स्थितीत सार्वजनिक मार्गदर्शन पहा.','તાત્કાલિક પશુ કટોકટી માટે જાહેર માર્ગદર્શન જુઓ.'],
createTicket:['Create support ticket','सहायता टिकट बनाएं','सहाय्यता तिकीट तयार करा','સહાય ટિકિટ બનાવો'],
category:['Issue category','समस्या की श्रेणी','समस्येचा प्रकार','સમસ્યાનો પ્રકાર'],
account:['Account and sign-in','खाता और लॉगिन','खाते आणि लॉगिन','એકાઉન્ટ અને સાઇન-ઇન'],
appointments:['Appointments','अपॉइंटमेंट','अपॉइंटमेंट','એપોઇન્ટમેન્ટ'],
professional:['Professional services','पेशेवर सेवाएं','व्यावसायिक सेवा','વ્યાવસાયિક સેવાઓ'],
technical:['Technical issue','तकनीकी समस्या','तांत्रिक समस्या','ટેક્નિકલ સમસ્યા'],
accessibility:['Accessibility','सुगम्यता','सुलभता','સુલભતા'],
billing:['Billing or payments','बिल और भुगतान','बिले आणि पेमेंट','બિલ અને ચુકવણી'],
other:['Other issue','अन्य समस्या','इतर समस्या','અન્ય સમસ્યા'],
subject:['Subject','विषय','विषय','વિષય'],
details:['Details','विवरण','तपशील','વિગતો'],
submitTicket:['Submit private support request','निजी सहायता अनुरोध भेजें','खाजगी सहाय्यता विनंती पाठवा','ખાનગી સહાય વિનંતી મોકલો'],
myTickets:['My support requests','मेरे सहायता अनुरोध','माझ्या सहाय्यता विनंत्या','મારી સહાય વિનંતીઓ'],
refresh:['Refresh ticket history','टिकट इतिहास ताज़ा करें','तिकीट इतिहास अद्ययावत करा','ટિકિટ ઇતિહાસ તાજો કરો'],
previous:['Previous','पिछला','मागील','પાછલું'],
next:['Next','अगला','पुढील','આગળ'],
conversation:['Ticket conversation','टिकट बातचीत','तिकीट संभाषण','ટિકિટ સંવાદ'],
yourReply:['Your reply','आपका उत्तर','तुमचे उत्तर','તમારો જવાબ'],
sendReply:['Send private reply','निजी उत्तर भेजें','खाजगी उत्तर पाठवा','ખાનગી જવાબ મોકલો'],
privacyTitle:['Privacy & account deletion requests','गोपनीयता और खाता हटाने के अनुरोध','गोपनीयता आणि खाते हटवण्याच्या विनंत्या','ગોપનીયતા અને એકાઉન્ટ કાઢવાની વિનંતીઓ'],
privacyIntro:['Request access to personal information, correction or account deletion review.','व्यक्तिगत जानकारी पाने, सुधारने या खाता हटाने की समीक्षा का अनुरोध करें।','वैयक्तिक माहिती, दुरुस्ती किंवा खाते हटवण्याच्या पुनरावलोकनाची विनंती करा.','વ્યક્તિગત માહિતી મેળવવા, સુધારવા અથવા એકાઉન્ટ કાઢવાની સમીક્ષા માટે વિનંતી કરો.'],
noDeletion:['Submitting a request does not delete your account or medical records.','अनुरोध भेजने से खाता या चिकित्सा रिकॉर्ड नहीं मिटते।','विनंती केल्याने खाते किंवा वैद्यकीय नोंदी हटत नाहीत.','વિનંતી કરવાથી એકાઉન્ટ અથવા તબીબી રેકોર્ડ દૂર થતા નથી.'],
submitPrivacy:['Submit confidential request','गोपनीय अनुरोध भेजें','गोपनीय विनंती पाठवा','ખાનગી વિનંતી મોકલો'],
requestType:['Request type','अनुरोध का प्रकार','विनंतीचा प्रकार','વિનંતીનો પ્રકાર'],
dataAccess:['Access to my data','मेरा डेटा देखें','माझ्या डेटाचा प्रवेश','મારા ડેટાનો પ્રવેશ'],
dataCorrection:['Correct my information','मेरी जानकारी सुधारें','माझी माहिती दुरुस्त करा','મારી માહિતી સુધારો'],
deleteReview:['Request account deletion review','खाता हटाने की समीक्षा मांगें','खाते हटवण्याचे पुनरावलोकन मागा','એકાઉન્ટ કાઢવાની સમીક્ષા માંગો'],
privacyHistory:['My privacy requests','मेरे गोपनीयता अनुरोध','माझ्या गोपनीयता विनंत्या','મારી ગોપનીયતા વિનંતીઓ'],
refreshStatuses:['Refresh statuses','स्थिति ताज़ा करें','स्थिती अद्ययावत करा','સ્થિતિ તાજી કરો'],
privacyWarn:['Approved does not mean deleted. Medical retention review is separate.','मंजूरी का अर्थ डेटा हटना नहीं है। चिकित्सा रिकॉर्ड की समीक्षा अलग है।','मंजुरी म्हणजे माहिती हटवली असे नाही. वैद्यकीय नोंदींचा आढावा वेगळा आहे.','મંજૂરી એટલે માહિતી કાઢી નાખી નથી. તબીબી રેકોર્ડની સમીક્ષા અલગ છે.'],
adminSupport:['Private Support Command Centre','निजी सहायता प्रशासन','खाजगी सहाय्यता प्रशासन','ખાનગી સહાય વ્યવસ્થાપન'],
adminPrivacy:['Independent privacy request review','स्वतंत्र गोपनीयता समीक्षा','स्वतंत्र गोपनीयता पुनरावलोकन','સ્વતંત્ર ગોપનીયતા સમીક્ષા'],
adminBack:['← Admin Command Centre','← प्रशासन केंद्र','← प्रशासक केंद्र','← સંચાલક કેન્દ્ર'],
adminRefresh:['Refresh review queue','समीक्षा सूची ताज़ा करें','पुनरावलोकन यादी अद्ययावत करा','સમીક્ષા યાદી તાજી કરો'],
fallback:['Some interface text remains in English until verified translations are available.','सत्यापित अनुवाद उपलब्ध होने तक कुछ पाठ अंग्रेज़ी में रहेगा।','पडताळलेले भाषांतर उपलब्ध होईपर्यंत काही मजकूर इंग्रजीत राहील.','ચકાસાયેલ અનુવાદ ઉપલબ્ધ થાય ત્યાં સુધી થોડું લખાણ અંગ્રેજીમાં રહેશે.']
};
function index(){let lang='en';try{lang=localStorage.getItem(KEY)||'en'}catch{}return LANGS.includes(lang)?LANGS.indexOf(lang):0}
let current=index();
function t(key){const values=dict[key];return values?.[current]||values?.[0]||key}
function apply(){
 document.documentElement.lang=LANGS[current];
 for(const el of document.querySelectorAll('[data-vfh-i18n]'))el.textContent=t(el.dataset.vfhI18n);
 for(const el of document.querySelectorAll('[data-vfh-i18n-placeholder]'))el.setAttribute('placeholder',t(el.dataset.vfhI18nPlaceholder));
 const selector=document.getElementById('vfh-language-selector');if(selector)selector.value=LANGS[current];
}
function setLanguage(lang){if(!LANGS.includes(lang))lang='en';current=LANGS.indexOf(lang);try{localStorage.setItem(KEY,lang)}catch{}apply();document.dispatchEvent(new CustomEvent('vfh:language-change',{detail:{language:lang}}));}
function init(){
 if(document.getElementById('vfh-language-switch'))return;
 const box=document.createElement('div');box.id='vfh-language-switch';box.style.cssText='display:flex;align-items:center;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin:8px 0';
 const label=document.createElement('label');label.setAttribute('for','vfh-language-selector');label.dataset.vfhI18n='language';
 const select=document.createElement('select');select.id='vfh-language-selector';select.style.cssText='font:inherit;width:auto;max-width:100%;padding:8px 12px;border:1px solid #a1b6a7;border-radius:9px;background:white;color:#153d30';
 for(const [code,name]of [['en','English'],['hi','हिन्दी'],['mr','मराठी'],['gu','ગુજરાતી']]){const o=document.createElement('option');o.value=code;o.textContent=name;select.append(o)}
 select.addEventListener('change',()=>setLanguage(select.value));box.append(label,select);
 const target=document.querySelector('main');target?.insertBefore(box,target.firstChild);
 apply();
}
window.VFLocale=Object.freeze({t,getLanguage:()=>LANGS[current],setLanguage,apply});
window.addEventListener('storage',ev=>{if(ev.key===KEY){current=index();apply()}});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
