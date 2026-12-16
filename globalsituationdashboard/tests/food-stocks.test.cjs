// Run from the chart directory with node --test tests/food-stocks.test.cjs.
// Exercise the actual injected adapter without a network, Redis or USDA key.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const tpl = readFileSync(join(__dirname, '../templates/_public-jobs.tpl'), 'utf8');
const start = tpl.indexOf('async function psdArchive(');
const end = tpl.indexOf("adapt('food-stocks'", start);
assert.ok(start >= 0 && end > start);
const adapter = tpl.slice(start, end).replace("await import('@e965/xlsx')", 'xlsx');
const header = 'Commodity_Code,Commodity_Description,Country_Code,Country_Name,Market_Year,Calendar_Year,Month,Attribute_ID,Attribute_Description,Unit_ID,Unit_Description,Value';
const attrs = [20, 28, 57, 86, 88, 125, 176, 178];

function rows(year) {
  return Array.from({ length: 50 }, (_, i) => attrs.map(attr => [
    '0410000', 'Wheat', String.fromCharCode(65 + Math.floor(i / 26), 65 + i % 26),
    'Country', year, year, 6, attr, 'Item', 8, '1000 MT', i + attr,
  ])).flat();
}

function fixture(data) {
  let downloads = 0;
  const fetch = async () => { downloads++; return { ok: true, body: [] }; };
  const content = Buffer.from([header, ...data].join('\r\n'));
  const xlsx = { CFB: { read() {}, find: () => ({ content }) } };
  // Fixtures have no quoted fields. Keep the header check and year filter intact.
  const papa = { parse: csv => ({ errors: [], data: csv.split('\n').map(line => line.split(',')) }) };
  const load = new Function('fetch', 'xlsx', 'Papa', 'Buffer', 'AbortSignal',
    'const archives = {};\n' + adapter + '\nreturn publicPsd;');
  const read = load(fetch, xlsx, papa, Buffer, AbortSignal);
  return { get: year => read('0410000', year), downloads: () => downloads };
}

test('a single archive supports the third year when the two newer years are missing', async () => {
  const f = fixture(rows(2024));
  assert.equal((await f.get(2026)).rows.length, 0);
  assert.equal((await f.get(2025)).rows.length, 0);
  assert.equal((await f.get(2024)).rows.length, 408);
  assert.equal(f.downloads(), 1);
});

test('world totals include each reporter once for each attribute and market year', async () => {
  const f = fixture([...rows(2026), ...rows(2025)]);
  const result = (await f.get(2026)).rows;
  assert.equal(result.length, 408);
  const world = result.filter(r => r.countryCode === '00');
  assert.equal(world.length, 8);
  for (const attr of attrs) {
    assert.equal(world.find(r => r.attributeId === attr).value, 1225 + 50 * attr);
  }
});

for (const [name, change] of [
  ['invalid unit', a => { a[0][9] = 7; }],
  ['negative value', a => { a[0][11] = -1; }],
  ['duplicate', a => a.push(a[0])],
  ['missing attribute', a => a.pop()],
  ['mixed releases', a => { a[0][6] = 3; }],
  ['unexpected world row', a => { a[0][2] = '00'; }],
]) {
  test(name + ' rejects this year without poisoning the fallback', async () => {
    const bad = rows(2026);
    change(bad);
    const f = fixture([...bad, ...rows(2025)]);
    await assert.rejects(f.get(2026), /Invalid PSD observation|Incomplete or mixed/);
    assert.equal((await f.get(2025)).rows.length, 408);
  });
}


test('only actual world records carry the aggregation method', () => {
  const label = new Function('FOOD_STOCKS_WORLD_KEY', adapter + '\nreturn labelPsdWorld;')('_world');
  const snapshot = { US: {} };
  label(snapshot, '');
  assert.deepEqual(snapshot, { US: {} });
  snapshot._world = { commodities: {} };
  label(snapshot, '');
  assert.equal(snapshot._world.aggregationMethod, 'sum-of-reporting-areas');
  label(snapshot, 'test-key');
  assert.equal(snapshot._world.aggregationMethod, 'usda-world');
  assert.deepEqual(snapshot.US, {});
});
