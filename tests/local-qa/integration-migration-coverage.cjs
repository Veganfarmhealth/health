/* Fail closed if integration CI accidentally omits newly shipped migrations.
 * Historical replay still covers every migration; this checks the isolated
 * representative integration schema built from application-schema.sql.
 */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const w=fs.readFileSync('.github/workflows/veganfarm-integrated-qa.yml','utf8');
const list=w.match(/for file in ([^\n]+); do/);
assert.ok(list,'Integrated migration loop not found');
const names=list[1].trim().split(/\s+/);
assert.equal(names.length,new Set(names).size,'Duplicate migration in integration workflow');
const path=require('node:path');
// Integration CI temporarily quarantines SQL migrations before starting local Supabase.
// Inspect the exact migration directory used by the replay, rather than the emptied source.
const root=process.env.QA_MIGRATIONS_DIR||
 (fs.existsSync('/tmp/veganfarm-integration-migrations')?'/tmp/veganfarm-integration-migrations':'supabase/migrations');
assert.ok(fs.existsSync(root),'Integrated SQL migration directory unavailable');
const disk=fs.readdirSync(root).filter(s=>s.endsWith('.sql'));
for(const name of disk)assert.ok(fs.statSync(path.join(root,name)).isFile(),'Migration entry must be a regular file: '+name);
for(const name of names)assert.ok(disk.includes(name),'Integrated migration file missing on disk: '+name);
const newer=disk.filter(s=>s>='20261229000000').sort();
const selected=names.filter(s=>s>='20261229000000');
assert.deepEqual(selected,newer,'ALL recent clinical, rescue and security migrations must replay in deterministic order');
console.log('PASS integrated migration manifest: '+selected.length+' recent SQL migrations, no omissions or duplicates');
