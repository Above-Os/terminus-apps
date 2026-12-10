import {WebSocketServer} from 'ws';
import pg from 'pg';

function decode(data,binary){
  if(!binary){
    const v=JSON.parse(data.toString());
    return Array.isArray(v)?v:[v.join_ref,v.ref,v.topic,v.event,v.payload];
  }
  if(data.length<7||data[0]!==3||data[6]!==1)throw Error('Unsupported broadcast frame');
  let offset=7;
  const fields=[];
  for(const n of data.subarray(1,6)){fields.push(data.toString('utf8',offset,offset+n));offset+=n;}
  return [fields[0],fields[1],fields[2],'broadcast',{event:fields[3],payload:JSON.parse(data.toString('utf8',offset))}];
}
async function allowedRows(path,token){
  const r=await fetch('http://127.0.0.1:3101/'+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(3000)});
  return r.ok?await r.json():[];
}
async function identity(token){
  const r=await fetch('http://127.0.0.1:9999/user',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(3000)});
  if(!r.ok)throw Error('Workspace login required');
  return (await r.json()).id;
}
async function cursorAccess(channel,write){
  const id=channel.topic.slice('realtime:cursors:'.length);
  if(!/^\d+$/.test(id))return false;
  if(write)return (await allowedRows('workspace_members?select=user_id&workspace_id=eq.'+id+'&organization_staff=is.false&user_id=eq.'+channel.id,channel.token)).length>0;
  const ids=await allowedRows('rpc/current_workspace_ids',channel.token);
  return ids.some(value=>String(value)===id);
}
export async function realtime(server,config){
  const listener=new pg.Client({connectionString:config.uri,keepAlive:true});
  await listener.connect();
  const tables=new Set((await listener.query("select tablename from pg_publication_tables where pubname='supabase_realtime' and schemaname='public'")).rows.map(r=>r.tablename));
  const channels=new Set();
  const wss=new WebSocketServer({server,path:'/realtime/v1/websocket',maxPayload:32768});
  let nextId=1;
  wss.on('connection',(socket,req)=>{
    const v2=new URL(req.url,'http://workspace').searchParams.get('vsn')==='2.0.0';
    const mine=new Map();
    const send=(join,ref,topic,event,payload)=>{
      if(socket.bufferedAmount>524288){socket.close(1013);return;}
      if(socket.readyState===1)socket.send(JSON.stringify(v2?[join,ref,topic,event,payload]:{join_ref:join,ref,topic,event,payload}));
    };
    const leave=topic=>{
      const c=mine.get(topic);
      channels.delete(c);mine.delete(topic);
      if(c?.present)void sendPresence(c,false).catch(()=>{});
    };
    socket.on('close',()=>{for(const topic of mine.keys())leave(topic);});
    let pending=0,chain=Promise.resolve();
    socket.on('message',(data,binary)=>{
      if(++pending>64){socket.close(1008);return;}
      chain=chain.then(async()=>{
        const [join,ref,topic,event,payload]=decode(data,binary);
        const reply=(status,response={})=>send(join,ref,topic,'phx_reply',{status,response});
        if(event==='heartbeat'){reply('ok');return;}
        if(event==='phx_leave'){leave(topic);reply('ok');return;}
        if(event==='phx_join'){
          if(typeof topic!=='string'||topic.length>250||mine.size>=64||channels.size>=2048)throw Error('Invalid channel');
          const token=payload.access_token,id=await identity(token);
          const bindings=payload.config?.postgres_changes??[];
          if(!Array.isArray(bindings)||bindings.length>64)throw Error('Invalid bindings');
          const cursor=/^realtime:cursors:\d+$/.test(topic);
          const channel={topic,token,id,cursor,bindings:[],seen:new Set(),send:(e,p)=>send(join,null,topic,e,p)};
          if(cursor&&(!payload.config?.private||!await cursorAccess(channel,false)))throw Error('Private workspace');
          for(const b of bindings){
            if(b.schema!=='public'||!tables.has(b.table)||!['INSERT','UPDATE','DELETE','*'].includes(b.event))throw Error('Unknown binding');
            if(b.filter&&!/^[a-z_][a-z0-9_]*=(?:eq\.[\w.-]+|in\.\([\w.,-]+\))$/.test(b.filter))throw Error('Invalid filter');
            channel.bindings.push({...b,id:nextId++});
          }
          leave(topic);mine.set(topic,channel);channels.add(channel);reply('ok',{postgres_changes:channel.bindings});return;
        }
        const c=mine.get(topic);
        if(!c)throw Error('Unknown channel');
        if(event==='access_token'){
          if(await identity(payload.access_token)!==c.id)throw Error('Identity changed');
          c.token=payload.access_token;return;
        }
        if(c.cursor&&['broadcast','presence'].includes(event)){
          if(!await cursorAccess(c,true))throw Error('Cursor write denied');
          if(event==='broadcast'){
            const v=payload.payload;
            if(!['cursor','cursor-leave'].includes(payload.event)||v?.userId!==c.id)throw Error('Invalid cursor');
            const point={userId:c.id};
            if(payload.event==='cursor'){if(!Number.isFinite(v.x)||!Number.isFinite(v.y))throw Error('Invalid position');Object.assign(point,{x:v.x,y:v.y});}
            for(const peer of channels)if(peer!==c&&peer.topic===topic&&await cursorAccess(peer,false))
              peer.send('broadcast',{type:'broadcast',event:payload.event,payload:point});
          }
          if(event==='presence'){
            if(!['track','untrack'].includes(payload.event))throw Error('Invalid presence');
            c.present=payload.event==='track';
            await sendPresence(c,c.present);
          }
          reply('ok');return;
        }
        reply('error');
      }).catch(()=>socket.close(1008,'Invalid or unauthorized subscription')).finally(()=>pending--);
    });
  });
  async function sendPresence(c,present){
    const info={[c.id]:{metas:[{userId:c.id,phx_ref:c.id}]}};
    for(const peer of channels)if(peer.topic===c.topic&&await cursorAccess(peer,false))
      peer.send('presence_diff',{joins:present?info:{},leaves:present?{}:info});
  }
  await listener.query('listen rerun_changes');
  async function dispatch(change){
    if(!tables.has(change.table))return;
    const key=JSON.stringify([change.table,change.key]);
    for(const c of channels){
      const ids=[];let row=null;
      for(const b of c.bindings){
        if(b.table!==change.table||(b.event!=='*'&&b.event!==change.event))continue;
        if(change.event==='DELETE'){if(c.seen.has(key)&&await identity(c.token).catch(()=>null)===c.id)ids.push(b.id);continue;}
        const params=new URLSearchParams();
        for(const [column,value] of Object.entries(change.key))params.set(column,'eq.'+value);
        if(b.filter){const i=b.filter.indexOf('=');params.append(b.filter.slice(0,i),b.filter.slice(i+1));}
        const [record]=await allowedRows(change.table+'?'+params,c.token);
        if(record){ids.push(b.id);row=record;}
      }
      if(ids.length){
        if(row){if(c.seen.size>=10000)c.seen.delete(c.seen.values().next().value);c.seen.add(key);}
        if(change.event==='DELETE')c.seen.delete(key);
        c.send('postgres_changes',{ids,data:{schema:'public',table:change.table,type:change.event,
          commit_timestamp:change.at,columns:[],record:row??{},old_record:change.event==='INSERT'?{}:change.key,errors:null}});
      }
    }
  }
  let delivery=Promise.resolve(),queued=0;
  listener.on('notification',n=>{
    if(++queued>1000){for(const client of wss.clients)client.close(1013);queued--;return;}
    delivery=delivery.then(()=>dispatch(JSON.parse(n.payload))).catch(()=>{for(const client of wss.clients)client.close(1011);}).finally(()=>queued--);
  });
  listener.on('error',()=>process.exit(1));
}
