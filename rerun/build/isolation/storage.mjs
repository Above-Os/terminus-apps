import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {randomUUID,timingSafeEqual} from 'node:crypto';

// Only these server-managed buckets are used by the pinned Rerun release.
export const privateBuckets=new Set(['agent-archives','agent-shares','foreman-files','published']);
export const publicBuckets=new Set(['banner-illustrations','blob-illustrations','changelog-images','coworker-images','expert-photos','landing-media','organization-fonts','organization-icons','service-icons','template-media','user-avatars','workspace-logos']);
const secureEqual=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function fail(status,message){throw Object.assign(Error(message),{status});}
async function jsonBody(req){
  const parts=[];let size=0;
  for await(const part of req){size+=part.length;if(size>1048576)fail(413,'Request too large');parts.push(part);}
  try{return JSON.parse(Buffer.concat(parts).toString());}catch{fail(400,'Invalid JSON');}
}
export function storageHandler({sharedUrl,sharedService,sharedAnon,serviceToken,prefix,db}){
  async function request(path,opts={},key=sharedService){
    const headers=new Headers(opts.headers);headers.set('apikey',key);headers.set('Authorization','Bearer '+key);
    return fetch(new URL('/storage/v1/'+path,sharedUrl),{...opts,headers,redirect:'error'});
  }
  async function ensureBucket(bucket){
    let physical;
    const conn=await db.connect();
    try{
      await conn.query('begin');
      await conn.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[prefix+bucket]);
      const exists=await conn.query('select physical from rerun_install.storage_buckets where logical=$1',[bucket]);
      if(!exists.rowCount){
        physical=prefix+randomUUID()+'-'+bucket;
        const r=await request('bucket',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({id:physical,name:physical,public:publicBuckets.has(bucket),...(bucket==='organization-fonts'?{allowed_mime_types:['font/woff2']}: {})})});
        // A failed commit may leave an empty bucket. A retry allocates a new name
        // and never adopts a bucket that could belong to another installation.
        if(!r.ok)fail(409,'Could not reserve a private bucket name');
        await conn.query('insert into rerun_install.storage_buckets values($1,$2)',[bucket,physical]);
      }else physical=exists.rows[0].physical;
      await conn.query('commit');
    }catch(e){await conn.query('rollback');throw e;}finally{conn.release();}
    return physical;
  }
  return async function storage(req,res){
    const url=new URL(req.url,'http://workspace');
    const parts=url.pathname.slice('/storage/v1/'.length).split('/').map(decodeURIComponent);
    if(parts.some(p=>!p||p==='.'||p==='..'||/[\\/%\x00-\x1f]/.test(p)))fail(400,'Invalid storage path');
    const admin=secureEqual(req.headers.authorization,'Bearer '+serviceToken);
    let mode=parts[0],index=1,body=null;
    if(mode==='object'&&['public','authenticated','list','sign'].includes(parts[1])){mode+='/'+parts[1];index=2;}
    const method=req.method;
    const publicRead=['GET','HEAD'].includes(method)&&['object/public','object/sign'].includes(mode);
    if(!publicRead&&!admin)fail(403,'Storage authorization required');
    if(!['bucket','object','object/public','object/sign','object/authenticated','object/list'].includes(mode))fail(404,'Unknown endpoint');
    if(mode==='bucket'&&method==='POST'&&parts.length===1){body=await jsonBody(req);}
    const bucket=body?.id??parts[index];
    if(!publicBuckets.has(bucket)&&!privateBuckets.has(bucket))fail(404,'Unknown workspace bucket');
    if(mode==='object/public'&&!publicBuckets.has(bucket))fail(403,'Private bucket');
    if(mode==='bucket'&&!['POST','GET','PUT'].includes(method))fail(405,'Unsupported bucket operation');
    let physical;
    if(publicRead){
      const result=await db.query('select physical from rerun_install.storage_buckets where logical=$1',[bucket]);
      if(!result.rowCount)fail(404,'Missing bucket');
      physical=result.rows[0].physical;
    }else{physical=await ensureBucket(bucket);}
    if(mode==='bucket'&&['POST','PUT'].includes(method)){
      if(!body)body=await jsonBody(req);
      if(body.public!==undefined&&body.public!==publicBuckets.has(bucket))fail(400,'Bucket visibility is fixed');
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({name:bucket}));return;
    }
    parts[index]=physical;
    const headers=new Headers();
    for(const key of ['content-type','cache-control','x-upsert','range','if-none-match'])
      if(req.headers[key])headers.set(key,req.headers[key]);
    const opts={method,headers};
    if(!['GET','HEAD'].includes(method)){opts.body=req;opts.duplex='half';}
    const dest=parts.map(encodeURIComponent).join('/')+url.search;
    const r=await request(dest,opts,publicRead?sharedAnon:sharedService);
    for(const key of ['content-type','cache-control','etag','content-range','accept-ranges'])if(r.headers.has(key))res.setHeader(key,r.headers.get(key));
    res.statusCode=r.status;
    if(mode==='object/sign'&&method==='POST'&&r.ok){
      const value=await r.json();
      for(const row of Array.isArray(value)?value:[value]){
        if(typeof row.signedURL==='string'){
          const start='/object/sign/'+physical+'/';
          if(!row.signedURL.startsWith(start))fail(502,'Unexpected storage signature path');
          row.signedURL='/object/sign/'+bucket+'/'+row.signedURL.slice(start.length);
        }
      }
      res.end(JSON.stringify(value));
    }else if(r.body)await pipeline(Readable.fromWeb(r.body),res);
    else res.end();
  };
}
