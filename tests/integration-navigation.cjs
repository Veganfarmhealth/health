/* Integrating navigation and brand consistency. Static wiring checks only;
 * database role-authorization and authenticated page behavior are verified
 * by separate real local Supabase browser acceptance tests. */
const fs=require('node:fs'),assert=require('node:assert/strict');
const read=path=>fs.readFileSync(path,'utf8');
let n=0;
const pass=(label,ok)=>{assert.ok(ok,label);n++;console.log('PASS integration navigation '+label)};
for(const path of ['auth-callback.html','professional-reception.html','appointment-qr.html','animal-health-id.html']){
 const source=read(path);
 pass(path+' loads shared premium style',source.includes('href="assets/feature19-site.css"'));
}
const pro=read('pro.html'),account=read('account.html');
pass('professional navigation links to reception',pro.includes('id="navReception" href="professional-reception.html"'));
pass('reception link carries selected authorized clinic context',pro.includes("e('navReception').href='professional-reception.html?clinic='+encodeURIComponent(id)"));
pass('account navigates to private Animal Health IDs',account.includes('<a href="animal-health-id.html">Animal Health IDs</a>'));
pass('account navigates to appointment arrival QR',account.includes('<a href="appointment-qr.html">Arrival QR</a>'));
pass('premium assistant keeps its guided questions',read('health-guide.html').includes('assets/health-followups.js'));
pass('premium assistant keeps voice controls',read('health-guide.html').includes('assets/health-voice.js'));
pass('booking remains free',read('appointment.html').includes('Booking is free. No advance or booking fee.'));
console.log('INTEGRATED NAVIGATION TOTAL '+n+' PASSED; navigation only, not access certification');
