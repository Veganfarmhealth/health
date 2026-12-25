const assert=require('node:assert/strict');
const fs=require('node:fs');
const config=fs.readFileSync('supabase/config.toml','utf8');
const kinds=['magic_link','confirmation','invite','recovery','email_change','reauthentication'];
for(const kind of kinds){
 const html=fs.readFileSync('supabase/templates/'+kind+'.html','utf8');
 assert.match(config,new RegExp('\\[auth\\.email\\.template\\.'+kind+'\\]'));
 assert.ok(config.includes('./supabase/templates/'+kind+'.html'));
 assert.ok(html.includes('VEGANFARM')&&html.includes('HEALTH')&&html.includes('Every life deserves care.'));
 assert.match(html,/<table role="presentation"/);
 assert.match(html,/<meta name="viewport"/);
 assert.ok(!/sb_secret_|service_role|mail\.app\.supabase\.io|token=[a-f0-9]{32,}/i.test(html));
 if(kind==='reauthentication'){
   assert.ok(html.includes('{{ .Token }}'));
   assert.ok(!html.includes('{{ .ConfirmationURL }}'));
 }else{
   assert.ok(html.includes('href="{{ .ConfirmationURL }}"'));
 }
 console.log('PASS branded local Auth template '+kind);
}
console.log('BRANDED AUTH TEMPLATES '+kinds.length+'/6 STATIC CONTRACT PASSED');
