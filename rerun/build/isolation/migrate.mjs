import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import pg from 'pg';

const config=JSON.parse(await readFile('/run/rerun/migration.json','utf8'));
const client=new pg.Client({connectionString:config.ownerUri,connectionTimeoutMillis:10000});
const files='/app/apps/ui/supabase';
const digest=s=>createHash('sha256').update(s).digest('hex');
await client.connect();
try {
  const {rows:[id]}=await client.query('select current_database() as db,current_user as role');
  if(id.db!==config.database||id.role!==config.owner)throw Error('Refusing migrations on unexpected database');
  await client.query('select pg_advisory_lock(7834290135602)');
  await client.query(`begin;
    create schema if not exists rerun_install;
    create table if not exists rerun_install.history(name text primary key,hash text not null);
    create table if not exists rerun_install.storage_buckets(logical text primary key,physical text unique not null);
    create schema if not exists storage;
    create table if not exists storage.buckets(id text primary key,name text not null,public boolean not null);
    create table if not exists storage.objects(bucket_id text not null references storage.buckets,name text not null,primary key(bucket_id,name));
    create schema if not exists realtime;
    create table if not exists realtime.messages(id bigint generated always as identity primary key,extension text not null);
    alter table realtime.messages enable row level security;
    create or replace function realtime.topic() returns text language sql stable as $$select current_setting('realtime.topic',true)$$;
    grant usage on schema realtime to ${config.user};
    grant select,insert on realtime.messages to ${config.user};
    grant usage on schema auth to ${config.user},${config.anon};
    commit`);
  if(!(await client.query("select 1 from pg_publication where pubname='supabase_realtime'")).rowCount)
    await client.query('create publication supabase_realtime');
  const roles={anon:config.anon,authenticated:config.user,service_role:config.owner,supabase_auth_admin:config.owner};
  const wrapped=new Set(['20260824120000','20260829120000','20260914120000','20260918150000']);
  const migrations=(await readdir(files+'/migrations')).filter(f=>f.endsWith('.sql')).sort();
  for(const name of [...migrations,'seed.sql']){
    const seed=name==='seed.sql';
    const source=await readFile(files+(seed?'/':'/migrations/')+name,'utf8');
    const hash=digest(source);
    const {rows:[old]}=await client.query('select hash from rerun_install.history where name=$1',[name]);
    if(old?.hash===hash)continue;
    if(old&&!seed)throw Error('Installed migration checksum differs: '+name);
    let sql=source;
    if(!seed){
      sql=sql.replace(/\b(anon|authenticated|service_role|supabase_auth_admin)\b/g,role=>roles[role]);
      if(wrapped.has(name.split('_')[0]))sql=sql.replace(/^\s*begin;\s*$/im,'').replace(/^\s*commit;\s*$/im,'');
    }
    try{
      await client.query('begin');
      await client.query(sql);
      await client.query('insert into rerun_install.history values($1,$2) on conflict(name) do update set hash=excluded.hash',[name,hash]);
      await client.query('commit');
    }catch(e){await client.query('rollback');throw Error(name+' '+e.code+' '+e.message);}
  }
  await client.query("notify pgrst,'reload schema'");
  await client.query(`grant usage on schema rerun_install to ${config.database}_api;
    grant select,insert on rerun_install.storage_buckets to ${config.database}_api;
    create or replace function rerun_install.emit_key() returns trigger language plpgsql as $$
    declare keys jsonb; row_data jsonb;
    begin
      if TG_OP='DELETE' then row_data=to_jsonb(old); else row_data=to_jsonb(new); end if;
      select jsonb_object_agg(k,row_data->k) into keys from unnest(TG_ARGV) k;
      if octet_length(keys::text)<5000 then
        perform pg_notify('rerun_changes',jsonb_build_object('table',TG_TABLE_NAME,'event',TG_OP,'key',keys,'at',now())::text);
      end if;
      return null;
    end $$;`);
  const published=await client.query(`select c.relname as name, array_agg(quote_literal(a.attname) order by k.ord) as keys
    from pg_publication_tables p join pg_class c on c.oid=format('%I.%I',p.schemaname,p.tablename)::regclass
    join pg_index i on i.indrelid=c.oid and i.indisprimary
    cross join lateral unnest(i.indkey) with ordinality as k(num,ord)
    join pg_attribute a on a.attrelid=c.oid and a.attnum=k.num
    where p.pubname='supabase_realtime' and p.schemaname='public' group by c.relname`);
  for(const row of published.rows){
    if(!/^[a-z_][a-z_0-9]*$/.test(row.name))throw Error('Invalid published table');
    await client.query(`create or replace trigger rerun_row_changed after insert or update or delete on public."${row.name}"
      for each row execute function rerun_install.emit_key(${row.keys.join(',')})`);
  }
  console.log(migrations.length+' private database migrations and seed verified');
}finally{await client.end();}
