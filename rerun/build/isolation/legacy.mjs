import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import pg from 'pg';
import {copyLegacyFiles, fileSource} from './legacy-files.mjs';

if(process.env.LEGACY_IMPORT!=='yes')process.exit(0);
const cfg=JSON.parse(await readFile('/run/rerun/migration.json','utf8'));
const bridge=JSON.parse(await readFile('/run/rerun/bridge.json','utf8'));
const endpoint=new URL('/pg/query',process.env.SHARED_SUPABASE_URL);
if(endpoint.protocol!=='https:')throw Error('Expected the legacy project HTTPS entrance');
const secret=process.env.SHARED_SERVICE_KEY;
const db=new pg.Client({connectionString:cfg.ownerUri,connectionTimeoutMillis:10000});
const ident=s=>'"'+s.replaceAll('"','""')+'"';
const literal=s=>"'"+s.replaceAll("'","''")+"'";
const sha=s=>createHash('sha256').update(s).digest('hex');
// GoTrue reads these columns into Go strings. Fresh sessions must start with
// empty pending actions; SQL NULL does not decode into those fields.
const emptyActions=['confirmation_token','recovery_token','email_change_token_current','email_change_token_new',
  'email_change','phone_change_token','phone_change','reauthentication_token'];
async function source(query){
  const r=await fetch(endpoint,{method:'POST',redirect:'error',headers:{apikey:secret,'Content-Type':'application/json'},
    body:JSON.stringify({query}),signal:AbortSignal.timeout(120000)});
  if(!r.ok)throw Error('Could not read legacy project (HTTP '+r.status+')');
  return r.json();
}
async function verifyRelease(){
  const root='/app/apps/ui/supabase/';
  const files=(await readdir(root+'migrations')).filter(s=>s.endsWith('.sql')).sort();
  const records=await source("select version, encode(sha256(convert_to(statements[1],'UTF8')),'hex') as hash from supabase_migrations.schema_migrations order by version");
  if(records.length!==files.length)throw Error('Unrecognized legacy migration history');
  for(const [i,name] of files.entries()){
    if(records[i].version!==name.split('_')[0]||records[i].hash!==sha(await readFile(root+'migrations/'+name)))throw Error('Legacy migration source mismatch: '+name);
  }
  const [seed]=await source("select hash from supabase_migrations.seed_files where path='supabase/seed.sql'");
  if(seed?.hash!==sha(await readFile(root+'seed.sql')))throw Error('Unrecognized legacy seed');
}
async function descriptors(){
  const {rows}=await db.query(`select c.relname as name,array_agg(a.attname::text order by a.attnum) as cols
    from pg_class c join pg_attribute a on a.attrelid=c.oid
    where c.relnamespace='public'::regnamespace and c.relkind='r' and a.attnum>0 and not a.attisdropped and a.attgenerated=''
    group by c.relname order by c.relname`);
  const tables=rows.map(({name,cols})=>({name:'public.'+name,rel:'public.'+ident(name),cols,
    sql:'select '+cols.map(ident).join(',')+' from public.'+ident(name)+' t',order:'t.ctid'}));
  const membership='exists(select 1 from public.users p where p.id=u.id)';
  const [special]=await source(`select exists(select 1 from auth.users u where ${membership} and
    (u.is_sso_user or u.is_anonymous or u.email is null or nullif(u.phone,'') is not null or exists(select 1 from auth.mfa_factors f where f.user_id=u.id and f.status='verified')
    or exists(select 1 from auth.identities i where i.user_id=u.id and i.provider<>'email'))) as unsupported`);
  if(special?.unsupported)throw Error('An existing Rerun account requires a non-email identity or verified MFA. The legacy project is preserved.');
  const userCols=['instance_id','id','aud','role','email','email_confirmed_at','last_sign_in_at','created_at','updated_at','banned_until','deleted_at','raw_app_meta_data','raw_user_meta_data',...emptyActions];
  const userExpr=userCols.map(c=>emptyActions.includes(c)?"''::text as "+ident(c):c==='role'?literal(cfg.user)+' as role':c==='raw_app_meta_data'?
    `jsonb_build_object('provider','email','providers',jsonb_build_array('email')) as raw_app_meta_data`:
    c==='raw_user_meta_data'?`jsonb_strip_nulls(jsonb_build_object('name',u.raw_user_meta_data->'name','full_name',u.raw_user_meta_data->'full_name','avatar_url',u.raw_user_meta_data->'avatar_url')) as raw_user_meta_data`:'u.'+ident(c));
  tables.push({name:'auth.users',rel:'auth.users',cols:userCols,sql:'select '+userExpr.join(',')+' from auth.users u where '+membership,order:'u.id'});
  const identityCols=['id','provider_id','user_id','identity_data','provider','last_sign_in_at','created_at','updated_at'];
  tables.push({name:'auth.identities',rel:'auth.identities',cols:identityCols,sql:'select '+identityCols.map(c=>'i.'+ident(c)).join(',')+
    " from auth.identities i join public.users p on p.id=i.user_id where i.provider='email'",order:'i.id'});
  tables.push(fileSource());
  return tables;
}
const digest="md5(coalesce(string_agg(md5(doc),'' order by md5(doc) collate \"C\"),''))";
async function fingerprints(tables){
  return source(tables.map(t=>`select ${literal(t.name)} as name,count(*)::text as n,${digest} as hash from
    (select row_to_json(r)::text as doc from (${t.sql}) r) records`).join(' union all '));
}
async function stage(tables,initial){
  await db.query('create temp table legacy_rows(name text,doc text) on commit preserve rows');
  for(const t of tables){
    const total=Number(initial.get(t.name).n);
    for(let skip=0;skip<total;skip+=32){
      const rows=await source(`select row_to_json(r)::text as doc from (${t.sql} order by ${t.order} limit 32 offset ${skip}) r`);
      await db.query('insert into legacy_rows select $1, unnest($2::text[])',[t.name,rows.map(r=>r.doc)]);
    }
  }
  const copied=await db.query(`select name,count(*)::text as n,${digest} as hash from legacy_rows group by name`);
  for(const [name,expected] of initial){
    const actual=copied.rows.find(r=>r.name===name);
    if(expected.n==='0'&&!actual)continue;
    if(actual?.hash!==expected.hash||actual?.n!==expected.n)throw Error('Source changed during copy: '+name);
  }
}
async function restoreRows(tables){
  const relations=tables.filter(t=>t.rel),names=relations.map(t=>t.rel);
  const {rows:fks}=await db.query(`select conrelid::regclass::text as rel,conname,condeferrable,condeferred
    from pg_constraint where contype='f' and conrelid=any($1::regclass[])`,[names]);
  const {rows:triggers}=await db.query(`select tgrelid::regclass::text as rel,tgname,tgenabled from pg_trigger
    where not tgisinternal and tgenabled in ('O','A') and tgrelid=any($1::regclass[])`,[names]);
  for(const f of fks)await db.query('alter table '+f.rel+' alter constraint '+ident(f.conname)+' deferrable initially deferred');
  for(const t of triggers)await db.query('alter table '+t.rel+' disable trigger '+ident(t.tgname));
  // Only the newly provisioned destination is touched. The service catalog and
  // other seeded rows are replaced by the source's actual versions.
  await db.query('set constraints all deferred');
  for(const t of relations.filter(t=>t.name.startsWith('public.')))await db.query('delete from '+t.rel);
  for(const t of relations){
    const cols=t.cols.map(ident).join(',');
    await db.query(`insert into ${t.rel}(${cols}) overriding system value select ${t.cols.map(c=>'r.'+ident(c)).join(',')}
      from legacy_rows s cross join lateral json_populate_record(null::${t.rel},s.doc::json) r where s.name=$1`,[t.name]);
  }
  await db.query('set constraints all immediate');
  for(const f of fks)await db.query('alter table '+f.rel+' alter constraint '+ident(f.conname)+
    (f.condeferrable?(f.condeferred?' deferrable initially deferred':' deferrable initially immediate'):' not deferrable initially immediate'));
  for(const t of triggers)await db.query('alter table '+t.rel+(t.tgenabled==='A'?' enable always trigger ':' enable trigger ')+ident(t.tgname));
  const {rows:seqs}=await db.query("select c.relname from pg_class c where relkind='S' and relnamespace='public'::regnamespace order by relname");
  if(seqs.length){
    const states=await source(seqs.map(s=>'select '+literal(s.relname)+' as name,last_value::text,is_called from public.'+ident(s.relname)).join(' union all '));
    for(const s of states)await db.query('select setval($1::regclass,$2::bigint,$3::boolean)',['public.'+ident(s.name),s.last_value,s.is_called]);
  }
}
async function run(){
  const {rows:[identity]}=await db.query('select current_database() as name,current_user as owner');
  if(identity.name!==cfg.database||identity.owner!==cfg.owner||!/^rerun_[0-9a-f]{24}$/.test(identity.name))throw Error('Unexpected migration destination');
  await db.query('select pg_advisory_lock(7834290135603)');
  await db.query('create table if not exists rerun_install.legacy_import(version text primary key, completed_at timestamptz default now())');
  if((await db.query("select 1 from rerun_install.legacy_import where version='0.1.7'")).rowCount){
    await db.query('update auth.users set '+emptyActions.map(c=>ident(c)+'=coalesce('+ident(c)+", '')").join(',')+
      ' where '+emptyActions.map(c=>ident(c)+' is null').join(' or '));
    return;
  }
  if((await db.query('select 1 from auth.users union all select 1 from public.workspaces limit 1')).rowCount)throw Error('Destination contains workspace data; refusing legacy import');
  await verifyRelease();
  const tables=await descriptors();
  const initial=new Map((await fingerprints(tables)).map(row=>[row.name,row]));
  await stage(tables,initial);
  const files=await copyLegacyFiles({db,bridge,endpoint,secret,source});
  await db.query('begin');
  await restoreRows(tables);
  for(const t of tables.filter(t=>t.rel)){
    const {rows:[actual]}=await db.query(`select count(*)::text as n,${digest} as hash from
      (select row_to_json(r)::text as doc from (select ${t.cols.map(ident).join(',')} from ${t.rel}) r) records`);
    if(actual.hash!==initial.get(t.name).hash||actual.n!==initial.get(t.name).n)throw Error('Destination verification failed: '+t.name);
  }
  for(const row of await fingerprints(tables)){
    if(row.hash!==initial.get(row.name).hash||row.n!==initial.get(row.name).n)throw Error('Legacy data changed before cutover: '+row.name);
  }
  await db.query("insert into rerun_install.legacy_import(version) values('0.1.7')");
  await db.query('commit');
  console.log('Legacy import committed; app accounts:',initial.get('auth.users').n,'workspaces:',initial.get('public.workspaces').n,'verified files:',files);
}
try{await db.connect();await run();}catch(e){await db.query('rollback').catch(()=>{});throw Error('Legacy migration: '+e.message);}
finally{await db.end();}
