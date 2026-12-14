import { onShutdown } from './shutdown.mjs'
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {storageHandler} from './storage.mjs';
import {realtime} from './realtime.mjs';

const c=JSON.parse(await readFile('/run/rerun/bridge.json','utf8'));
const storage = storageHandler(c);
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
onShutdown(server);
server.listen(3102,'127.0.0.1');
