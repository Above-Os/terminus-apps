// Run with node --test tests/api-keys.test.cjs and Helm on PATH.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { readFileSync } = require('node:fs');
const chart = join(__dirname, '..');

function render(...extra) {
  return execFileSync(process.env.HELM || 'helm', [
    'template', 'dashboard', chart, '--set-string',
    'user.zone=example.invalid,userspace.appCache=/tmp/cache,bfl.username=owner,domain.api=api.example.invalid',
    ...extra,
  ], { encoding: 'utf8' });
}

function field(yaml, name) {
  const line = yaml.split('\n').find(line => line.startsWith('  ' + name + ': '));
  assert.ok(line, 'missing ' + name);
  return JSON.parse(line.slice(line.indexOf(': ') + 2));
}

test('fresh installs generate distinct MCP keys shared by the page, gateway and web', () => {
  const yaml = render();
  const key = field(yaml, 'WORLDMONITOR_VALID_KEYS');
  assert.match(key, /^[A-Za-z0-9]{64}$/);
  assert.notEqual(key, field(render(), 'WORLDMONITOR_VALID_KEYS'));
  assert.equal(Buffer.from(field(yaml, 'MCP_OPERATOR_KEY'), 'base64').toString(), key);
  assert.equal(JSON.parse(field(yaml, 'key.json')).key, key);
  assert.deepEqual(JSON.parse(field(yaml, 'endpoint.json')), {
    mcp: 'https://api.example.invalid/api/mcp', custom: false,
  });
  const encoded = Buffer.from(key).toString('hex').match(/../g).map(x => '\\\\x' + x).join('');
  assert.ok(yaml.includes(encoded));
  assert.match(yaml, /location = \/api\/mcp \{\s+if \(\$operator_allowed = 0\) \{ return 401;/);
  assert.match(yaml, /location \/api\/ \{\s+return 401;/);
});

test('custom operator keys enable REST and only the first key appears on the page', () => {
  const yaml = render('--set-string', 'olaresEnv.WORLDMONITOR_VALID_KEYS=first\\,second');
  assert.equal(field(yaml, 'WORLDMONITOR_VALID_KEYS'), 'first,second');
  assert.deepEqual(JSON.parse(field(yaml, 'key.json')), { key: 'first' });
  assert.equal(JSON.parse(field(yaml, 'endpoint.json')).custom, true);
  assert.doesNotMatch(yaml, /MCP_OPERATOR_KEY/);
  assert.match(yaml, /location \/api\/ \{\s+if \(\$operator_allowed = 0\) \{ return 401;/);
});

test('the private owner page and API use separate listeners', () => {
  const manifest = readFileSync(join(chart, 'OlaresManifest.yaml'), 'utf8').replaceAll('\r', '');
  assert.match(manifest, /- name: keys\n  host: worldmonitor-keys\n  port: 8082\n(?:  .*\n)*?  authLevel: private\n/);
  const yaml = render('--set-string', 'olaresEnv.USE_OLARES_ROUTER=false');
  const [internal, owner] = yaml.split('listen 8081;')[1].split('listen 8082;');
  assert.doesNotMatch(internal, /key\.json|\/srv\/keypage/);
  assert.match(owner, /if \(\$http_x_bfl_user != "owner"\) \{ return 403; \}/);
  assert.match(owner, /private, no-store/);
  assert.match(owner, /location = \/key\.json \{\s+if \(\$http_x_key_request != "reveal"\)/);
  assert.match(owner, /location \/ \{ return 404; \}/);
});
