import {createHash,randomUUID} from 'node:crypto';
import {publicBuckets,privateBuckets} from './storage.mjs';

export function fileSource(){
  const names=[...publicBuckets,...privateBuckets].map(b=>"'"+b+"'").join(',');
  return {name:'storage.objects',order:'o.bucket_id,o.name',sql:`select o.bucket_id,o.name,o.version,b.public,o.metadata->>'eTag' as etag,
    o.owner_id is null or exists(select from public.users u where u.id::text=o.owner_id) as known_owner
    from storage.objects o join storage.buckets b on b.id=o.bucket_id where o.bucket_id in (${names})`};
}
export async function copyLegacyFiles({db,bridge,endpoint,secret}){
  function request(path, method='GET',body){
    return fetch(new URL('/storage/v1/'+path,endpoint),{method,redirect:'error',
      headers:{apikey:secret,Authorization:'Bearer '+secret,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(600000)});
  }
  async function digest(bucket,name){
    const path=name.split('/');
    if(path.some(x=>!x||x==='.'||x==='..'||/[\\%\x00-\x1f]/.test(x)))throw Error('Unsupported legacy object path');
    const r=await request('object/'+bucket+'/'+path.map(encodeURIComponent).join('/'));
    if(!r.ok)throw Error('Unable to verify Storage contents (HTTP '+r.status+')');
    const hash=createHash('sha256');
    for await(const part of r.body)hash.update(part);
    return hash.digest('hex');
  }
  const {rows:objects}=await db.query("select doc::jsonb as file from legacy_rows where name='storage.objects' order by doc");
  const workspaceBuckets=new Set(['workspace-logos','foreman-files','published','agent-shares']);
  const ids=async table=>new Set((await db.query("select doc::jsonb->>'id' as id from legacy_rows where name=$1",[table])).rows.map(r=>r.id));
  const workspaces=await ids('public.workspaces'),users=await ids('public.users');
  for(const {file} of objects){
    if(!file.known_owner||file.public!==publicBuckets.has(file.bucket_id))throw Error('Legacy bucket ownership or visibility differs from the Rerun layout');
    const [folder]=file.name.split('/');
    if(file.name.includes('/')&&((workspaceBuckets.has(file.bucket_id)&&workspaces.has(folder))||(file.bucket_id==='user-avatars'&&users.has(folder))))continue;
    // Other keys need a persisted asset reference. An ownerless object in a
    // familiar bucket alone is insufficient evidence that it belongs to Rerun.
    const match=await db.query(`select 1 from legacy_rows r cross join lateral jsonb_each(r.doc::jsonb) f
      where r.name like 'public.%' and jsonb_typeof(f.value)='string'
      and f.key ~ '(url|path|storage_key|thumbnail_key|icon|image|photo|avatar)$'
      and ((f.value #>> '{}')=$1 or right(split_part(f.value #>> '{}','?',1),length($2))=$2) limit 1`,
      [file.name,'/storage/v1/object/public/'+file.bucket_id+'/'+file.name]);
    if(!match.rowCount)throw Error('Cannot attribute an object in '+file.bucket_id+' to a legacy Rerun record. Review bucket ownership before upgrading.');
  }
  const mapping=new Map((await db.query('select logical,physical from rerun_install.storage_buckets')).rows.map(r=>[r.logical,r.physical]));
  for(const {file} of objects){
    let physical=mapping.get(file.bucket_id);
    if(!physical){
      physical=bridge.prefix+randomUUID()+'-'+file.bucket_id;
      const created=await request('bucket','POST',{id:physical,name:physical,public:file.public,
        ...(file.bucket_id==='organization-fonts'?{allowed_mime_types:['font/woff2']}: {})});
      if(!created.ok)throw Error('Could not allocate destination bucket (HTTP '+created.status+')');
      await db.query('insert into rerun_install.storage_buckets values($1,$2)',[file.bucket_id,physical]);
      mapping.set(file.bucket_id,physical);
    }
    const copied=await request('object/copy','POST',{bucketId:file.bucket_id,sourceKey:file.name,destinationBucket:physical,destinationKey:file.name});
    if(!copied.ok){
      // On retry the verified destination may already exist. Accept only exact bytes.
      const reason=await copied.json().catch(()=>({}));
      if(!['Duplicate','ResourceAlreadyExists','KeyAlreadyExists'].includes(reason.error)&&String(reason.statusCode)!=='409')
        throw Error('Storage copy failed (HTTP '+copied.status+')');
    }
    if(await digest(file.bucket_id,file.name)!==await digest(physical,file.name))throw Error('Storage content checksum mismatch');
  }
  return objects.length;
}
