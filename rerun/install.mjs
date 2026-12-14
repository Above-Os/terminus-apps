import {createHmac} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import pg from 'pg';
import {ensureDatabase} from './private-database.mjs';

const env=process.env;
function roleOf(key){
  try {return JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role;}catch{return null;}
}
if(roleOf(env.SHARED_SERVICE_KEY)!=='service_role')throw Error('Enter the local Supabase service_role key');
const endpoint=new URL('/pg/query',env.SHARED_SUPABASE_URL);
if(endpoint.protocol!=='https:') throw Error('The installer needs the local Supabase HTTPS entrance');
async function query(sql){
  const r=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
    headers:{apikey:env.SHARED_SERVICE_KEY,'Content-Type':'application/json'},body:JSON.stringify({query:sql})});
  if(!r.ok) throw Error('Supabase provisioning returned HTTP '+r.status);
  return r.json();
}
const seed=env.INSTALLATION_SECRET;
const {database,owner}=await ensureDatabase(query,seed);
const derive=name=>createHmac('sha256',seed).update(name).digest('hex');
const anon=database+'_anon',user=database+'_user',api=database+'_api';
for(const [role,login] of [[anon,false],[user,false],[api,true]]){
  const marker='rerun/'+derive(role);
  const inspect=()=>query(`select shobj_description(oid,'pg_authid') as marker,rolcanlogin as login,
    rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls or rolinherit as elevated
    from pg_roles where rolname='${role}'`);
  if(!(await inspect()).length){
    try{
      await query(`begin; create role ${role} ${login?"login password '"+derive('api')+"'":'nologin'} noinherit;
        comment on role ${role} is '${marker}'; commit`);
    }catch(e){if(!(await inspect()).length) throw e;}
  }
  const [r]=await inspect();
  if(r?.marker!==marker||r.elevated||r.login!==login) throw Error('Conflicting installation role');
}
await query(`begin; grant ${anon},${user},${owner} to ${api}; grant connect on database ${database} to ${api}; commit`);
const address=env.POOL_HOST;
const poolPort=Number(env.POOL_PORT);
if(!address||!Number.isInteger(poolPort)||poolPort<1||poolPort>65535)throw Error('Invalid session pool address');
const uri=(role,password)=>`postgresql://${role}.supabase:${password}@${address}:${poolPort}/${database}`;
const ownerUri=uri(owner,seed);
const client=new pg.Client({connectionString:ownerUri,connectionTimeoutMillis:10000});
await client.connect();
try{
  const {rows:[id]}=await client.query('select current_database() as db,current_user as owner');
  if(id.db!==database||id.owner!==owner)throw Error('Pool connected to the wrong database or role');
  const registry = await client.query("select to_regclass('rerun_install.storage_buckets') as relation");
  if (registry.rows[0].relation) {
    const legacy = await client.query('select 1 from rerun_install.storage_buckets limit 1');
    if (legacy.rowCount) throw Error('Existing Supabase files require migration before switching to PVC storage');
  }
  await client.query(`begin;
    revoke create on schema public from public;
    create schema if not exists auth authorization ${owner};
    create schema if not exists extensions authorization ${owner};
    create extension if not exists pgcrypto with schema extensions;
    grant usage on schema public,auth,extensions to ${anon},${user};
    commit`);
}finally{await client.end();}
const secret=derive('session');
function jwt(role){
  const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const data=encode({typ:'JWT',alg:'HS256'})+'.'+encode({role,iss:'rerun'});
  return data+'.'+createHmac('sha256',secret).update(data).digest('base64url');
}
const files={
  'auth.env':`GOTRUE_DB_DATABASE_URL='${ownerUri}?search_path=auth'\nGOTRUE_JWT_SECRET='${secret}'\nGOTRUE_JWT_ADMIN_ROLES='${owner}'\nGOTRUE_JWT_DEFAULT_GROUP_NAME='${user}'\n`,
  'rest.conf':`db-uri = "${uri(api,derive('api'))}"\ndb-schemas = "public"\ndb-extra-search-path = "public,extensions"\ndb-anon-role = "${anon}"\njwt-secret = "${secret}"\nserver-host = "127.0.0.1"\nserver-port = 3101\ndb-pool = 4\n`,
  'web.env':`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='${jwt(anon)}'\nSUPABASE_SECRET_KEY='${jwt(owner)}'\n`,
  'migration.json':JSON.stringify({ownerUri,database,owner,anon,user}),
  'bridge.json':JSON.stringify({database,owner,user,uri:uri(api,derive('api')),serviceToken:jwt(owner),signingKey:derive('file-signing')}),
};
for(const [name,contents] of Object.entries(files)) await writeFile('/run/rerun/'+name,contents,{mode:0o600});
console.log('Private database identity and roles verified');
