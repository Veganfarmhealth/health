/* Fail-closed source contract for the legacy administrator entrypoint.
 * This complements, but does not replace, genuine GoTrue/RLS/MFA integration QA.
 */
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const html=fs.readFileSync('admin.html','utf8');
const script=html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
assert.ok(script,'Admin module script must exist');
new vm.Script(script.replace(/^import\s+[^;]+;/,''));
assert.match(html,/<input name="email" type="email" autocomplete="username" required>/,
 'Each admin must authenticate with their own email address');
assert.doesNotMatch(html,/value="veganfarmmovement@gmail.com" readonly/,
 'Never hard-code a single administrator identity');
assert.match(script,/db\.rpc\('check_health_admin'\)/,
 'Database-admin membership must be checked');
assert.match(script,/db\.auth\.getUser\(\)/,
 'Verified authentication identity required');
assert.match(script,/data\.user\.email_confirmed_at/,
 'Require verified administrator email');
assert.match(script,/db\.auth\.mfa\.getAuthenticatorAssuranceLevel\(\)/,
 'Must read actual session assurance level');
assert.match(script,/assurance\?\.currentLevel!=='aal2'/,
 'Fail closed for AAL1 sessions');
assert.match(script,/db\.auth\.mfa\.listFactors\(\)/,
 'Read individual MFA factors');
assert.match(script,/db\.auth\.mfa\.enroll\(\{factorType:'totp'/,
 'Support individual TOTP enrollment');
assert.match(script,/db\.auth\.mfa\.challengeAndVerify\(/,
 'Verify TOTP with Supabase Auth');
assert.match(script,/e\('mfaSecret'\)\.textContent=/,
 'Do not render enrollment secret as HTML');
assert.match(html,/id="mfaGate" hidden/,
 'MFA gate must initially be hidden');
assert.match(html,/id="panel" hidden/,
 'Privileged workspace must initially be hidden');
console.log('PASS admin entrypoint source parses and individual administrator MFA interface contract holds');
