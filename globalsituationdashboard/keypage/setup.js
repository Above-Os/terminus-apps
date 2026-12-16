'use strict';
const el = id => document.getElementById(id);
const zh = new URLSearchParams(location.search).get('lang') === 'zh-CN';
const text = (en, cn) => zh ? cn : en;
const toggle = el('toggle');
const copies = document.querySelectorAll('[data-copy]');
const statusText = message => { el('status').textContent = message; };
let timer;
let revision = 0;
let copyRevision = 0;

// Some embedded browsers isolate the clipboard of a cross-origin frame.
if (window.self !== window.top) {
  const link = el('popout');
  link.href = zh ? '/?lang=zh-CN' : '/?lang=en';
  link.hidden = false;
  if (zh) link.textContent = '无法粘贴？在独立窗口打开';
}

if (zh) {
  document.documentElement.lang = 'zh-CN';
  document.title = '全球态势看板 · MCP 接入';
  el('title').textContent = '连接 Lares 或其他 MCP 客户端';
  el('intro').textContent = '在 Lares 打开 Settings → MCP → Add server，选择 Streamable HTTP 并填写服务名称。';
  el('keyLabel').textContent = 'API 密钥';
  el('hint').textContent = '把地址和完整的 JSON 分别粘贴到 Lares 的 MCP URL 和 Headers 中。不要在对话或截图中分享密钥和 JSON。';
  for (const b of copies) b.textContent = {url:'复制地址', key:'复制密钥', headers:'复制 JSON'}[b.dataset.copy];
}

function hide() {
  revision++;
  copyRevision++;
  clearTimeout(timer);
  el('key').value = el('headers').value = '';
  toggle.textContent = text('Show key and JSON', '显示密钥和 JSON');
  toggle.setAttribute('aria-pressed', 'false');
}
hide();
document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
window.addEventListener('pagehide', hide);

async function readKey() {
  const res = await fetch('/key.json', { cache: 'no-store', headers: { 'X-Key-Request': 'reveal' } });
  if (!res.ok) throw Error();
  const { key } = await res.json();
  if (!key || typeof key !== 'string') throw Error();
  return { key, headers: JSON.stringify({ 'X-WorldMonitor-Key': key }) };
}

toggle.onclick = async () => {
  statusText('');
  if (el('key').value) return hide();
  const current = ++revision;
  try {
    const values = await readKey();
    if (revision !== current || document.hidden) return;
    el('key').value = values.key;
    el('headers').value = values.headers;
    toggle.textContent = text('Hide key and JSON', '隐藏密钥和 JSON');
    toggle.setAttribute('aria-pressed', 'true');
    timer = setTimeout(hide, 30000);
  } catch { statusText(text('Sign in again and reload.', '请重新登录后刷新。')); }
};

for (const button of copies) {
  button.onclick = async () => {
    statusText('');
    // Secret reads can finish after a later click or after the page is hidden.
    const current = ++copyRevision;
    const field = button.dataset.copy;
    try {
      const value = field === 'url' ? el('url').value : (await readKey())[field];
      if (current !== copyRevision || document.hidden) return;
      await navigator.clipboard.writeText(value);
      if (current !== copyRevision) return;
      statusText(text('Copied', '已复制') + ' · ' + { url: 'MCP URL', key: text('API key', '密钥'), headers: 'JSON' }[field]);
    } catch {
      if (current !== copyRevision) return;
      statusText(text('Select and copy manually.', '请显示后手动复制。'));
    }
  };
}

async function setup() {
  const response = await fetch('/endpoint.json', { cache: 'no-store' });
  if (!response.ok) throw Error();
  const { mcp, custom } = await response.json();
  if (!mcp) throw Error();
  el('url').value = mcp;
  el('source').textContent = custom
    ? text('Showing the first configured operator key.', '页面使用配置中的第一把操作员密钥。')
    : text('Auto-generated for MCP. Set WORLDMONITOR_VALID_KEYS to replace it and enable REST access.',
           '当前密钥由系统自动生成，仅用于 MCP。设置 WORLDMONITOR_VALID_KEYS 可替换它并开启 REST 访问。');
  for (const b of copies) b.disabled = false;
  toggle.disabled = false;
}
setup().catch(() => statusText(text('Unable to load the endpoint. Sign in and reload.', '无法加载地址，请登录后刷新。')));
