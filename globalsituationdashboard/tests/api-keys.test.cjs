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
    'user.zone=example.invalid,userspace.appCache=/tmp/cache,bfl.username=owner,domain.api=api.example.invalid,domain.dashboard=d.example.invalid,domain.keys=k.example.invalid',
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
  assert.match(manifest, /- name: keys\n(?:  .*\n)*?  invisible: true/);
  assert.match(yaml, /const host = "k\.example\.invalid"/);
  assert.match(yaml, /frame-ancestors https:\/\/d\.example\.invalid;/);
  assert.match(yaml, /mountPath: \/usr\/share\/nginx\/html\/dashboard.html/);
  assert.match(yaml, /frame\.allow = 'clipboard-write'/);
  const [internal, owner] = yaml.split('listen 8081;')[1].split('listen 8082;');
  assert.doesNotMatch(internal, /key\.json|\/srv\/keypage/);
  assert.match(owner, /if \(\$http_x_bfl_user != "owner"\) \{ return 403; \}/);
  assert.match(owner, /private, no-store/);
  assert.match(owner, /location = \/key\.json \{\s+if \(\$http_x_key_request != "reveal"\)/);
  assert.match(owner, /location \/ \{ return 404; \}/);
});

test('copy actions write the MCP URL, key and Lares headers while masked', async () => {
  const { runInNewContext } = require('node:vm');
  const fields = new Map();
  const el = id => {
    if (!fields.has(id)) fields.set(id, { setAttribute() {} });
    return fields.get(id);
  };
  const buttons = ['url', 'key', 'headers'].map(copy => ({ dataset: { copy }, disabled: true }));
  const clipboard = [];
  const mcp = 'https://api.example.invalid/api/mcp';
  const key = 'test-only';
  const requests = [];
  let onPageHide;
  runInNewContext(readFileSync(join(chart, 'keypage/setup.js'), 'utf8'), {
    document: { getElementById: el, querySelectorAll: () => buttons, addEventListener() {} },
    window: { self: {}, top: {}, addEventListener(name, fn) { if (name === 'pagehide') onPageHide = fn; } },
    URLSearchParams, location: { search: '?lang=en' },
    navigator: { language: 'zh-CN', clipboard: { writeText: async value => clipboard.push(value) } },
    clearTimeout,
    fetch: async path => {
      requests.push(path);
      return { ok: true, json: async () => path === '/endpoint.json' ? { mcp } : { key } };
    },
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(el('popout').hidden, false);
  assert.equal(el('popout').href, '/?lang=en');
  assert.equal(el('toggle').textContent, 'Show key and JSON');
  assert.match(readFileSync(join(chart, 'keypage/index.html'), 'utf8'),
    /id="popout" href="\/" target="_blank" rel="noopener noreferrer" hidden/);
  assert.deepEqual(requests, ['/endpoint.json']);
  for (const button of buttons) {
    assert.equal(button.disabled, false);
    await button.onclick();
  }
  assert.deepEqual(clipboard, [mcp, key, JSON.stringify({ 'X-WorldMonitor-Key': key })]);
  assert.equal(el('key').value, '');
  assert.equal(el('headers').value, '');

  // A delayed secret response must never overwrite a more recent URL copy.
  clipboard.length = 0;
  await Promise.all([buttons[2].onclick(), buttons[0].onclick()]);
  assert.deepEqual(clipboard, [mcp]);
  assert.match(el('status').textContent, /MCP URL/);
  const pending = buttons[1].onclick();
  onPageHide();
  await pending;
  assert.deepEqual(clipboard, [mcp]);
});

test('toolbar follows the dashboard language and passes only supported locales to the frame', () => {
  const root = { lang: 'en' };
  const elements = {};
  let update;
  const document = {
    documentElement: root, currentScript: { dataset: { keys: 'https://keys.example.invalid' } },
    body: { append() {} }, head: { append() {} }, querySelector() { return null; },
    createElement(tag) {
      return elements[tag] = { lastChild: {}, setAttribute() {}, append() {}, showModal() {} };
    },
  };
  class MutationObserver {
    constructor(fn) { this.fn = fn; }
    observe(target) { if (target === root) update = this.fn; }
  }
  require('node:vm').runInNewContext(readFileSync(join(chart, 'keypage/button.js'), 'utf8'), {
    document, MutationObserver, window: { addEventListener() {} }, navigator: { language: 'zh-CN' },
  });
  const toolbar = elements.button;
  assert.equal(toolbar.title, 'MCP Setup');
  for (const [lang, label, expected] of [
    ['zh-CN', 'MCP 接入', 'zh-CN'], ['en', 'MCP Setup', 'en'], ['de', 'MCP Setup', 'en'],
  ]) {
    root.lang = lang;
    update();
    assert.equal(toolbar.lastChild.textContent, label);
    toolbar.onclick();
    assert.equal(elements.iframe.title, expected === 'zh-CN'
      ? '连接 Lares 或其他 MCP 客户端' : 'Connect Lares or other MCP clients');
    assert.equal(elements.iframe.src, 'https://keys.example.invalid/?lang=' + expected);
  }
});
