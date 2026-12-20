// Optional browser speech controls. No automatic recording, no audio stored by this app.
const lang=document.getElementById('voiceLanguage'),mic=document.getElementById('voiceStart'),stop=document.getElementById('voiceStop'),read=document.getElementById('voiceRead'),status=document.getElementById('voiceStatus'),symptoms=document.getElementById('symptoms');
const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
let recognition=null;
mic.disabled=!Recognition;
if(!Recognition)status.textContent='Microphone recognition is unavailable in this browser. Type your symptoms instead.';
function end(){mic.disabled=!Recognition;stop.disabled=true;recognition=null}
mic.onclick=()=>{
 if(!Recognition||recognition)return;
 try{const r=new Recognition();recognition=r;r.lang=lang.value==='hi-IN'?'hi-IN': 'en-IN';r.continuous=false;r.interimResults=false;
 r.onresult=e=>{const words=Array.from(e.results).map(x=>x[0].transcript).join(' ');symptoms.value=(symptoms.value+' '+words).trim().slice(0,2000);status.textContent='Review the transcript before submitting.'};
 r.onerror=()=>{status.textContent='Speech input unavailable or permission denied. Please type instead.';end()};
 r.onend=end;r.start();mic.disabled=true;stop.disabled=false;status.textContent='Listening…';}catch{end();status.textContent='Unable to start microphone. Type instead.'}
};
stop.onclick=()=>{recognition?.abort();end();status.textContent='Microphone stopped.';};
read.disabled=!('speechSynthesis' in window);
read.onclick=()=>{
 const answer=document.getElementById('answer').textContent.trim();
 const bubbles=document.querySelectorAll('#guidedLog .guided-bubble.assistant');
 const latest=bubbles.length?bubbles[bubbles.length-1].textContent.trim():'';
 const spoken=answer||latest;
 if(!spoken){status.textContent='Add symptoms or begin guided questions before playback.';return}
 const configured=document.getElementById('guidedLanguage')?.value||'auto';
 const fallback=lang.value==='hi-IN'?'hi':'en';
 const detected=window.VFHealthFollowups?.language(spoken,configured==='auto'?fallback:configured)||fallback;
 const locale=detected==='hi'?'hi-IN':'en-IN';
 try{
  window.speechSynthesis.cancel();
  const u=new SpeechSynthesisUtterance(spoken);u.lang=locale;u.rate=.95;
  u.onerror=()=>{status.textContent='Voice playback unavailable in this browser. You can read the text above.'};
  window.speechSynthesis.speak(u);
  status.textContent='Voice playback requested in '+(locale==='hi-IN'?'Hindi':'English/Hinglish')+'. Playback depends on installed device voices.';
 }catch{status.textContent='Voice playback unavailable. Read the text above.'}
};
document.getElementById('voiceSilence').onclick=()=>window.speechSynthesis?.cancel();
window.addEventListener('pagehide',()=>{recognition?.abort();window.speechSynthesis?.cancel()});
