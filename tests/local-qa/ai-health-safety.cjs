'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const page=fs.readFileSync('ai-health.html','utf8'),script=fs.readFileSync('assets/ai-health.js','utf8'),home=fs.readFileSync('index.html','utf8');
const checks=[
 ['homepage exposes AI guidance on desktop and mobile', (home.match(/href="ai-health[.]html"/g)||[]).length===2],
 ['AI page clearly reports provider unavailable',page.includes('Automated AI guidance is not currently configured')],
 ['emergency escalation does not ask users to wait for AI',page.includes('Do not wait for this page, an AI response or an online appointment')],
 ['symptom and species inputs are bounded',page.includes('id="species" maxlength="60"')&&page.includes('id="symptoms" maxlength="2000"')],
 ['no diagnosis or prescription claim',page.includes('No diagnosis or prescription is generated here')],
 ['voice input uses browser speech recognition with graceful fallback',script.includes('window.SpeechRecognition||window.webkitSpeechRecognition')&&script.includes('Voice input is not supported')],
 ['audio playback uses browser speech synthesis with fallback',script.includes('speechSynthesis')&&script.includes('Audio playback is not supported')],
 ['no outbound network request in assistant script',!['fetch(','XMLHttpRequest','WebSocket','sendBeacon'].some(x=>script.includes(x))],
 ['clipboard action handles denied permissions',script.includes('Clipboard unavailable. Select and copy')],
 ['page stops voice/audio on navigation',script.includes("addEventListener('pagehide'")],
];
for(const [name,ok] of checks){assert.ok(ok,name);console.log('PASS F14 safe integration '+name)}
console.log('F14 SAFE INTEGRATION '+checks.length+'/'+checks.length+' static assertions passed; provider integration remains unavailable');
