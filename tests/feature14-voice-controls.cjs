/* Deterministic browser contract tests for optional device speech APIs.
 * Test doubles verify integration wiring only; they are not hardware certification.
 */
const assert=require('node:assert/strict');const{chromium}=require('playwright');
let n=0;const pass=(s,v)=>{assert.ok(v,s);n++;console.log('PASS Feature14 voice '+s)};
(async()=>{const browser=await chromium.launch({headless:true});try{const p=await browser.newPage();
 await p.addInitScript(()=>{window.__voice={spoken:[],paused:false,resumed:false,cancelled:0,recognition:null};
 class Utterance{constructor(text){this.text=text;this.rate=1;this.lang='';window.__voice.last=this}}
 class Recognition{start(){window.__voice.recognition=this}abort(){window.__voice.aborted=true;if(window.__voice.throwAbort)throw new Error('device abort failed')}}
 Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:Utterance});window.SpeechRecognition=Recognition;
 Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{speaking:false,paused:false,speak(u){window.__voice.spoken.push({text:u.text,rate:u.rate,lang:u.lang});this.speaking=true;this.paused=false},pause(){this.paused=true;window.__voice.paused=true},resume(){this.paused=false;window.__voice.resumed=true},cancel(){this.speaking=false;this.paused=false;window.__voice.cancelled++}}});
 });
 await p.route('**/health-guide.html',async route=>{const response=await route.fetch();const html=(await response.text()).replace(/<script\b[^>]*type="module"[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<html\b([^>]*)>/i,'<html$1 class="customer-ready">');await route.fulfill({response,body:html,contentType:'text/html'})});
 await p.goto('http://127.0.0.1:4173/health-guide.html');await p.locator('#voiceStart').waitFor();
 await p.locator('#voiceLanguage').selectOption('hinglish');await p.locator('#voiceStart').click();
 const rec=await p.evaluate(()=>window.__voice.recognition?.lang);
 pass('Hinglish microphone uses Indian English recognition locale',rec==='en-IN');
 await p.evaluate(()=>{const r=window.__voice.recognition;r.onresult({resultIndex:0,results:[Object.assign([{transcript:'Dog ko khansi hai'}],{isFinal:true})]});r.onend()});
 pass('speech transcript is inserted for review',(await p.locator('#symptoms').inputValue()).includes('Dog ko khansi hai'));
 await p.locator('#voiceStart').click();
 await p.evaluate(()=>{
  const r=window.__voice.recognition;
  const evt={resultIndex:0,results:[Object.assign([{transcript:'Cat is limping'}],{isFinal:true})]};
  r.onresult(evt);r.onresult(evt);r.onend();
 });
 const normalized=await p.locator('#symptoms').inputValue();
 pass('replayed final browser results are inserted only once',normalized.split('Cat is limping').length===2);

 await p.locator('#answer').evaluate(e=>e.textContent='Please contact a veterinarian for an examination.');
 await p.locator('#voiceSpeed').selectOption('1.25');await p.locator('#voiceRead').click();
 await p.waitForFunction(()=>window.__voice.spoken.length>0,{timeout:3000}).catch(()=>{});
 const spoken=await p.evaluate(()=>({last:window.__voice.spoken[0]||null,status:document.querySelector('#voiceStatus')?.textContent,disabled:document.querySelector('#voiceRead')?.disabled}));
 pass('speech synthesis receives answer text '+JSON.stringify({status:spoken.status,disabled:spoken.disabled}),spoken.last?.text.includes('contact a veterinarian'));
 const utterance=spoken.last;
 pass('adjustable 1.25x rate is applied',utterance?.rate===1.25);
 pass('Hinglish response uses English India speech locale',utterance?.lang==='en-IN');
 await p.locator('#voicePause').click();pass('pause playback calls device API',await p.evaluate(()=>window.__voice.paused));
 await p.locator('#voicePause').click();pass('resume playback calls device API',await p.evaluate(()=>window.__voice.resumed));
 await p.locator('#voiceSilence').click();pass('stop playback cancels utterance',await p.evaluate(()=>window.__voice.cancelled>0));
 await p.locator('#voiceStart').click();
 await p.evaluate(()=>{const r=window.__voice.recognition;window.__oldRecognition=r;r.onerror({error:'not-allowed'})});
 pass('permission denial retains text fallback',await p.locator('#voiceStatus').textContent().then(t=>t.includes('permission denied')));
 await p.locator('#voiceStart').click();
 await p.evaluate(()=>window.__oldRecognition.onend());
 pass('stale recognition end cannot reset current microphone',await p.locator('#voiceStop').isEnabled());
 const count=await p.evaluate(()=>window.__voice.spoken.length);
 await p.locator('#voiceRead').click();
 pass('playback cannot start during microphone capture',await p.evaluate(n=>window.__voice.spoken.length===n,count));
 await p.evaluate(()=>window.__voice.throwAbort=true);
 await p.locator('#voiceStop').click();
 pass('device abort exception leaves microphone controls usable',await p.locator('#voiceStart').isEnabled()&&await p.locator('#voiceStop').isDisabled());
 await p.evaluate(()=>window.__voice.throwAbort=false);
 await p.locator('#voiceRead').click();
 await p.evaluate(()=>window.__oldUtterance=window.__voice.last);
 await p.locator('#voiceRead').click();
 await p.evaluate(()=>window.__oldUtterance.onend());
 pass('stale utterance end cannot disable current playback controls',await p.locator('#voicePause').isEnabled());
 await p.locator('#voiceStart').click();
 await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
 pass('navigation aborts capture and removes transcript callbacks',await p.evaluate(()=>window.__voice.aborted&&window.__voice.recognition.onresult===null));
 console.log('FEATURE14 VOICE CONTROL TOTAL '+n+' PASSED — browser API contract only; hardware and native voices not certified');
 }finally{await browser.close()}})().catch(e=>{console.error('FAIL Feature14 voice '+String(e?.message||e));process.exitCode=1});
