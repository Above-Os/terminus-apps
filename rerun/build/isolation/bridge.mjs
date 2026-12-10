import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {storageHandler} from './storage.mjs';
import {realtime} from './realtime.mjs';

const c=JSON.parse(await readFile('/run/rerun/bridge.json','utf8'));
const db=new pg.Pool({connectionString:c.uri,max:3,connectionTimeoutMillis:8000});
const endpoint=new URL(process.env.SHARED_SUPABASE_URL);
if(endpoint.protocol!=='https:')throw Error('Invalid shared Storage endpoint');
const storage=storageHandler({...c,db,sharedUrl:endpoint,sharedService:process.env.SHARED_SERVICE_KEY,sharedAnon:process.env.SHARED_ANON_KEY});
const server=createServer((req,res)=>{
  if(req.url==='/health'){res.writeHead(200);res.end('ok');return;}
  if(!req.url.startsWith('/storage/v1/')){res.writeHead(404);res.end();return;}
  storage(req,res).catch(e=>{
    if(res.headersSent){res.destroy();return;}
    res.writeHead(e.status??502,{'Content-Type':'application/json'});
    res.end(JSON.stringify({error:e.status?e.message:'Workspace storage unavailable'}));
  });
});
await realtime(server,c);
server.listen(3102,'127.0.0.1');
