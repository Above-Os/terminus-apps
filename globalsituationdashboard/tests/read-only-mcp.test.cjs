// Run with node --test tests/read-only-mcp.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Readable } = require('node:stream');

const source = readFileSync(join(__dirname, '../templates/_readonly-mcp.tpl'), 'utf8')
  .trim().split('\n').slice(1, -1).join('\n');
const start = new Function('require', 'process', 'fetch', source);

function fixture(env = { MCP_READER_KEY: 'test-operator' }) {
  const calls = [];
  let handler;
  const http = { createServer(_, fn) { handler = fn; return { listen() {} }; } };
  start(() => http, { env }, async (url, init) => {
    calls.push({ url, ...init, body: JSON.parse(init.body) });
    return Response.json({ result: { content: [{ type: 'text', text: 'ok' }] } });
  });
  async function request(msg, url = '/api/mcp', headers = {}) {
    const req = Object.assign(Readable.from([JSON.stringify(msg)]), {
      url, method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    });
    const res = { writeHead(status) { this.status = status; }, end(data) { if (data) this.rpc = JSON.parse(data); } };
    await handler(req, res);
    return res;
  }
  return { calls, request };
}
const rpc = (method, params = {}) => ({ jsonrpc: '2.0', id: 7, method, params });
const query = (name, args) => rpc('tools/call', { name, arguments: args });

test('reader refuses to start without an internal credential', () => {
  assert.throws(() => fixture({}), /Missing internal/);
});

test('handshake and discovery expose only six read-only queries', async () => {
  const { request, calls } = fixture();
  const init = await request(rpc('initialize', { protocolVersion: '2025-06-18' }));
  assert.equal(init.rpc.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.rpc.result.capabilities, { tools: {} });
  assert.equal((await request({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const { tools } = (await request(rpc('tools/list'))).rpc.result;
  assert.deepEqual(tools.map(t => t.name), ['get_country_risk', 'get_news_intelligence',
    'get_market_data', 'get_economic_data', 'get_infrastructure_status', 'get_natural_disasters']);
  assert.ok(tools.every(t => t.annotations.readOnlyHint && !t.inputSchema.additionalProperties));
  assert.equal(calls.length, 0);
});

test('deny REST, non-query methods, batches and requests outside the tool schema locally', async () => {
  const { request, calls } = fixture();
  const risk = args => query('get_country_risk', args);
  assert.equal((await request({}, '/api/intelligence/v1/get-risk-scores')).status, 401);
  assert.equal((await request([rpc('ping')])).status, 400);
  assert.equal((await request(rpc('ping'), '/api/mcp', { origin: 'https://example.invalid' })).status, 403);
  for (const msg of [rpc('resources/read'), query('unlisted_tool', {}), risk({}),
    risk({ country_code: 'DE', refresh: true }), risk({ country_code: 'DE', history_days: 91 }),
    risk({ country_code: ['DE'] }), query('get_market_data', { symbols: [42] })]) {
    assert.ok((await request(msg)).rpc.error);
  }
  assert.equal(calls.length, 0);
});

test('forward only the approved query to the fixed endpoint with a server-owned credential', async () => {
  const { request, calls } = fixture();
  const msg = query('get_country_risk', { country_code: 'DE' });
  msg.params._meta = { note: 'client data' };
  const result = await request(msg, '/api/mcp', { cookie: 'private', authorization: 'test' });
  assert.equal(result.rpc.id, 7);
  assert.equal(result.rpc.result.content[0].text, 'ok');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://worldmonitor:8080/api/mcp');
  assert.equal(calls[0].redirect, 'error');
  assert.equal(calls[0].headers['X-WorldMonitor-Key'], 'test-operator');
  assert.equal(calls[0].headers.cookie, undefined);
  assert.equal(calls[0].headers.authorization, undefined);
  assert.deepEqual(calls[0].body.params, { name: 'get_country_risk', arguments: { country_code: 'DE' } });
});
