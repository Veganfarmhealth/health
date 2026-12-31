// Feature 14 browser speech fallback. No audio is recorded or stored by Veganfarm Health.
// Recognition and synthesis are device/browser capabilities, not a hosted AI voice service.
const lang=document.getElementById('voiceLanguage');
const mic=document.getElementById('voiceStart'),stop=document.getElementById('voiceStop');
const read=document.getElementById('voiceRead'),pause=document.getElementById('voicePause');
const silence=document.getElementById('voiceSilence'),speed=document.getElementById('voiceSpeed');
const status=document.getElementById('voiceStatus'),symptoms=document.getElementById('symptoms');
const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
let recognition=null,utterance=null,paused=false;
mic.disabled=!Recognition;
if(!Recognition)status.textContent='Speech recognition is unavailable in this browser. Type symptoms instead.';
function end(){mic.disabled=!Recognition;stop.disabled=true;recognition=null}
function playbackDone(){utterance=null;paused=false;pause.disabled=true;pause.textContent='Pause playback'}
mic.onclick=()=>{
 if(!Recognition||recognition)return;
 try{
  // A new microphone session interrupts current playback but does not delete text.
  playbackDone();window.speechSynthesis?.cancel();
  const r=new Recognition();recognition=r;
  r.lang=lang.value==='hi-IN'?'hi-IN':'en-IN';
  r.continuous=false;r.interimResults=true;r.maxAlternatives=1;
  let finalText='',cancelled=false;
  r.onresult=event=>{
   if(recognition!==r||cancelled)return;
   // Browser recognition engines may replay previously-finalized results.
   // Reconstruct the transcript from the full result list, then insert once on end.
   const finalParts=[],interimParts=[];
   for(let i=0;i<event.results.length;i++){
    const transcript=(event.results[i][0]?.transcript||'').trim();
    if(!transcript)continue;
    (event.results[i].isFinal?finalParts:interimParts).push(transcript);
   }
   finalText=finalParts.join(' ');
   status.textContent=interimParts.length?'Listening: '+interimParts.join(' '):
     'Review the transcript before submitting.';
  };
  r.onerror=event=>{
   if(recognition!==r)return;
   cancelled=true;
   status.textContent=event.error==='not-allowed'?'Microphone permission denied. Type symptoms instead.':
    'Speech input unavailable. Type symptoms instead.';
   end();
  };
  r.onend=()=>{
   if(recognition!==r)return;
   if(!cancelled&&finalText.trim()){
    symptoms.value=(symptoms.value+' '+finalText.trim()).trim().slice(0,2000);
    symptoms.dispatchEvent(new Event('input',{bubbles:true}));
    status.textContent='Transcript added once. Review every word before submitting.';
   }
   end();
  };
  mic.disabled=true;stop.disabled=false;status.textContent='Listening…';r.start();
 }catch{end();status.textContent='Unable to start microphone. Type instead.'}
};
stop.onclick=()=>{const r=recognition;end();if(r){r.onerror=null;r.onresult=null;r.onend=null;try{r.abort()}catch{}}status.textContent='Microphone stopped without saving a partial transcript.'};
read.disabled=!('speechSynthesis'in window)||!('SpeechSynthesisUtterance'in window);
read.onclick=()=>{
 if(recognition){status.textContent='Stop the microphone before starting playback.';return}
 const answer=document.getElementById('answer').textContent.trim();
 const bubbles=document.querySelectorAll('#guidedLog .guided-bubble.assistant');
 const latest=bubbles.length?bubbles[bubbles.length-1].textContent.trim():'';
 const spoken=answer||latest;
 if(!spoken){status.textContent='Add symptoms or begin guided questions before playback.';return}
 const configured=document.getElementById('guidedLanguage')?.value||'auto';
 const fallback=lang.value==='hi-IN'?'hi':lang.value==='hinglish'?'hinglish':'en';
 const detected=window.VFHealthFollowups?.language(spoken,configured==='auto'?fallback:configured)||fallback;
 const locale=detected==='hi'?'hi-IN':'en-IN';
 const rate=Number(speed?.value||1);
 if(!Number.isFinite(rate)||rate<0.75||rate>1.5){status.textContent='Choose a playback speed between 0.75× and 1.5×.';return}
 try{
  playbackDone();window.speechSynthesis.cancel();
  const u=new SpeechSynthesisUtterance(spoken);utterance=u;u.lang=locale;u.rate=rate;
  u.onend=()=>{if(utterance===u)playbackDone()};u.onerror=()=>{if(utterance!==u)return;playbackDone();status.textContent='Voice playback unavailable. Read the text above.'};
  window.speechSynthesis.speak(u);
  pause.disabled=false;pause.textContent='Pause playback';
  status.textContent='Device voice playback requested in '+(locale==='hi-IN'?'Hindi':'English / Hinglish')+
   ' at '+rate+'×. Available voices depend on your device and browser.';
 }catch{playbackDone();status.textContent='Voice playback unavailable. Read the text above.'}
};
pause.onclick=()=>{
 if(!utterance||!('speechSynthesis'in window))return;
 if(window.speechSynthesis.paused){window.speechSynthesis.resume();paused=false;pause.textContent='Pause playback';status.textContent='Voice playback resumed.'}
 else if(window.speechSynthesis.speaking){window.speechSynthesis.pause();paused=true;pause.textContent='Resume playback';status.textContent='Voice playback paused.'}
};
silence.onclick=()=>{window.speechSynthesis?.cancel();playbackDone();status.textContent='Voice playback stopped.'};
window.addEventListener('pagehide',()=>{const r=recognition;end();if(r){r.onresult=null;r.onerror=null;r.onend=null;try{r.abort()}catch{}}playbackDone();window.speechSynthesis?.cancel()});
