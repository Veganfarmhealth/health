const assert = require('node:assert/strict');
const fs = require('node:fs');
const config = fs.readFileSync('supabase/config.toml', 'utf8');
const cases = [
  ['magic_link', 'Your secure sign-in link', '.ConfirmationURL'],
  ['confirmation', 'Confirm your Veganfarm Health email', '.ConfirmationURL'],
  ['invite', 'Your Veganfarm Health invitation', '.ConfirmationURL'],
  ['recovery', 'Reset your Veganfarm Health password', '.ConfirmationURL'],
  ['email_change', 'Confirm your updated email', '.ConfirmationURL'],
  ['reauthentication', 'Your Veganfarm Health verification code', '.Token'],
];
assert.match(config, /\[auth\.email\]/);
assert.match(config, /enable_confirmations\s*=\s*true/);
assert.match(config, /\[inbucket\]/);
assert.match(config, /port\s*=\s*54324/);
assert.match(config, /site_url\s*=\s*"http:\/\/127\.0\.0\.1:4173"/);
for (const [kind, subject, variable] of cases) {
  const html = fs.readFileSync(`supabase/templates/${kind}.html`, 'utf8');
  assert.match(config, new RegExp('\\[auth\\.email\\.template\\.' + kind + '\\]'));
  assert.ok(config.includes('./supabase/templates/' + kind + '.html'));
  assert.ok(config.includes('subject = "' + subject + '"'));
  assert.match(html, /<meta name="viewport"/);
  assert.match(html, /max-width:600px;width:100%/);
  assert.match(html, /VEGANFARM[\s\S]*HEALTH/);
  assert.ok(html.includes('{{ ' + variable + ' }}'));
  assert.doesNotMatch(html, /sb_secret_|service_role|service_role_key|access_token=[A-Za-z0-9._-]{16,}/i);
  if (kind === 'reauthentication') assert.doesNotMatch(html, /ConfirmationURL/);
  else {
    assert.match(html, /href="{{ \.ConfirmationURL }}"/);
    assert.match(html, /href="{{ \.ConfirmationURL }}"[^>]*>\{\{ \.ConfirmationURL \}\}<\/a>/);
  }
  console.log('PASS branded Auth template:', kind);
}
console.log('PASS all 6 branded Supabase Auth templates and local-only configuration');
