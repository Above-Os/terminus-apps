import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';

const root = new URL('./supabase/', import.meta.url);
const endpoint = new URL('/pg/query', process.env.SUPABASE_INTERNAL_URL);
const key = process.env.SUPABASE_SECRET_KEY;
if (endpoint.protocol !== 'https:' || !key) throw Error('Missing local Supabase connection');
const lock = 'perform pg_advisory_xact_lock(7834290135602);';
const literal = s => "'" + s.replaceAll("'", "''") + "'";

async function query(sql) {
  const res = await fetch(endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45000),
    headers: { 'Content-Type': 'application/json', apikey: key },
    body: JSON.stringify({query: sql})
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw Error('Supabase management API HTTP ' + res.status + ' ' + String(error.message || '').slice(0, 240));
  }
  return res.json();
}

// Each anonymous block is one transaction, including its migration-history write.
const block = body => 'do $rerun_install$ begin ' + lock + '\n' + body + '\nend $rerun_install$;';
const files = (await readdir(new URL('migrations/',root))).filter(f => f.endsWith('.sql')).sort();
const versions = files.map(f => literal(f.split('_')[0])).join(',');
await query(block(`
  declare known_project boolean := false;
  begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    select exists(select from supabase_migrations.schema_migrations where version='20260812121014') into known_project;
    if exists(select from supabase_migrations.schema_migrations where version not in (${versions})) then
      raise exception 'This project has migrations outside Rerun; use a dedicated project';
    end if;
  end if;
  if not known_project and
     (exists(select from pg_tables where schemaname='public') or exists(select from auth.users)) then
    raise exception 'This project already contains application data; refusing first-time setup';
  end if;
  end;
  create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations
    (version text primary key, statements text[], name text);
  create table if not exists supabase_migrations.seed_files (path text primary key, hash text not null);
`));
const history = new Set((await query('select version from supabase_migrations.schema_migrations')).map(row => row.version));
for (const filename of files) {
  const [,version,name] = /^(\d+)_(.+)\.sql$/.exec(filename);
  if (history.has(version)) continue;
  const source = await readFile(new URL('migrations/' + filename,root),'utf8');
  // Four upstream files explicitly wrap the whole migration in a transaction.
  const wrapped = ['20260824120000','20260829120000','20260914120000','20260918150000'].includes(version);
  const sql = wrapped ? source.replace(/^\s*begin;\s*$/im,'').replace(/^\s*commit;\s*$/im,'') : source;
  const execute = sql.replace(/^\s*--.*$/gm,'').trim() ? 'execute ' + literal(sql) + ';' : '';
  await query(block(`if not exists (select from supabase_migrations.schema_migrations where version=${literal(version)}) then
    ${execute}
    insert into supabase_migrations.schema_migrations(version,name,statements)
      values (${literal(version)},${literal(name)},array[${literal(source)}]);
    end if;`)).catch(e => { throw Error(filename + ': ' + e.message); });
}

const seedPath = 'supabase/seed.sql';
const seed = await readFile(new URL('seed.sql',root),'utf8');
const hash = createHash('sha256').update(seed).digest('hex');
const installed = await query('select hash from supabase_migrations.seed_files where path=' + literal(seedPath));
if (installed[0]?.hash !== hash) {
  // The catalog exceeds the HTTP request limit. Stage bounded chunks and apply the
  // reassembled file and its completion marker in the same database transaction.
  await query(block('create table if not exists supabase_migrations.rerun_seed_parts (hash text, part int, content text not null, primary key(hash,part));'));
  const chunks = seed.match(/[\s\S]{1,60000}/gu);
  for (const [index,chunk] of chunks.entries()) {
    await query('insert into supabase_migrations.rerun_seed_parts values (' + literal(hash) + ',' + index + ',' + literal(chunk) + ') on conflict do nothing');
  }
  await query(block(`if not exists (select from supabase_migrations.seed_files where path=${literal(seedPath)} and hash=${literal(hash)}) then
    if (select count(*) from supabase_migrations.rerun_seed_parts where hash=${literal(hash)}) <> ${chunks.length} then raise exception 'Incomplete seed'; end if;
    execute (select string_agg(content,'' order by part) from supabase_migrations.rerun_seed_parts where hash=${literal(hash)});
    insert into supabase_migrations.seed_files(path,hash) values (${literal(seedPath)},${literal(hash)})
      on conflict(path) do update set hash=excluded.hash;
    end if;
    delete from supabase_migrations.rerun_seed_parts where hash=${literal(hash)};`));
}
await query("notify pgrst, 'reload schema'");
console.log('Rerun database ready:',files.length,'migrations and services catalog verified');
