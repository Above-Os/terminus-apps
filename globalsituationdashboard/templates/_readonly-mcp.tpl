{{- define "worldmonitor.readOnlyMcp" -}}
// Stateless MCP subset for the internal entrance. Never proxy a caller's URL,
// headers or raw JSON-RPC envelope with the private operator credential.
const http = require('node:http');
const key = process.env.MCP_READER_KEY;
if (!key) throw Error('Missing internal MCP credential');

const country = { type: 'string', pattern: '^[A-Za-z]{2}$' };
const limit = { type: 'integer', minimum: 1, maximum: 50 };
const list = { type: 'array', minItems: 1, maxItems: 16,
  items: { type: 'string', pattern: '^[a-zA-Z0-9_.$^=-]{1,64}$' } };
function tool(name, description, properties, required = []) {
  return { name, description, annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties, required, additionalProperties: false } };
}
const tools = [
  tool('get_country_risk', 'Read a country instability score by two-letter country code.',
    { country_code: country, history_days: { type: 'integer', minimum: 1, maximum: 90 } }, ['country_code']),
  tool('get_news_intelligence', 'Read cached news and advisories. Some topics are global.', { country, limit }),
  tool('get_market_data', 'Read market quotes for symbols such as ^GSPC and ^IXIC.', { symbols: list, limit }),
  tool('get_economic_data', 'Read economic data such as ecb-fx-rates.', { dataset: list, limit }),
  tool('get_infrastructure_status', 'Read network observations such as outages and connectivity.',
    { country, dataset: list, limit }),
  tool('get_natural_disasters', 'Read natural disaster reports such as earthquakes.',
    { dataset: list, since_days: { type: 'integer', minimum: 1, maximum: 30 }, limit }),
];

function valid(rule, value) {
  if (!rule) return false;
  if (rule.type === 'integer') return Number.isInteger(value) && value >= rule.minimum && value <= rule.maximum;
  if (rule.type === 'string') return typeof value === 'string' && new RegExp(rule.pattern).test(value);
  return rule.type === 'array' && Array.isArray(value) && value.length >= rule.minItems &&
    value.length <= rule.maxItems && value.every(item => valid(rule.items, item));
}

async function dispatch(msg, send) {
  const { id, method, params } = msg || {};
  if (msg?.jsonrpc !== '2.0' || Array.isArray(msg)) return send(400);
  if (method === 'notifications/initialized' && id === undefined) return send(202);
  if (!Number.isSafeInteger(id) && typeof id !== 'string') return send(400);
  const reply = result => send(200, { jsonrpc: '2.0', id, result });
  const error = (code, message) => send(200, { jsonrpc: '2.0', id, error: { code, message } });
  if (method === 'initialize') {
    const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];
    return reply({ protocolVersion: versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0],
      capabilities: { tools: {} }, serverInfo: { name: 'global-situation-dashboard', version: '1.0.2' } });
  }
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools });
  if (method !== 'tools/call') return error(-32601, 'Method not available');
  const selected = tools.find(t => t.name === params?.name);
  if (!selected) return error(-32602, 'Tool not available in read-only mode');
  const schema = selected.inputSchema;
  const args = params.arguments ?? {};
  if (typeof args !== 'object' || Array.isArray(args) ||
      !schema.required.every(k => Object.hasOwn(args, k)) ||
      !Object.entries(args).every(([k,v]) => Object.hasOwn(schema.properties, k) && valid(schema.properties[k], v)))
    return error(-32602, 'Invalid read-only arguments');

  const res = await fetch('http://worldmonitor:8080/api/mcp', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'X-WorldMonitor-Key': key },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { name: selected.name, arguments: args } })
  });
  if (res.status === 429) return send(429);
  const rpc = await res.json();
  if (rpc.error) return error(rpc.error.code, rpc.error.code === -32029 ? 'Shared read limit reached' : 'Query failed');
  if (!res.ok || !rpc.result || JSON.stringify(rpc.result).includes(key)) return send(502);
  reply(rpc.result);
}

let inFlight = 0;
http.createServer({ requestTimeout: 15000 }, async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(body && JSON.stringify(body));
  };
  if (req.url === '/healthz') return send(200, 'ok');
  if (['/api/wm-session', '/api/sidecar-health'].includes(req.url)) return send(404);
  if (req.url !== '/api/mcp') return send(req.url.startsWith('/api/') ? 401 : 404);
  if (req.method !== 'POST') return send(405);
  if (req.headers.origin) return send(403);
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return send(415);
  let body = '';
  try {
    req.setEncoding('utf8');
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 16384) return send(413);
    }
    const msg = JSON.parse(body);
    if (inFlight >= 6) return send(429);
    inFlight++;
    try { await dispatch(msg, send); } catch { send(502); } finally { inFlight--; }
  } catch { send(400); }
}).listen(8081);
{{- end -}}
