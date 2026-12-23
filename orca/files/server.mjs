import {createGzip} from "node:zlib";
import {installOlares,checkLogin} from "./olares.mjs";
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import {extname,resolve} from "node:path";
import {spawn,execFile} from "node:child_process";
import {promisify} from "node:util";
const run=promisify(execFile);
if(process.getuid()!==1000) throw Error("Requires uid 1000");
process.umask(0o077);
const {HOME,ROUTER,OWNER,ZONE}=process.env;
const local=ZONE==="localhost";
if(!OWNER||!ZONE||!ROUTER) throw Error("Missing Olares identity");
const model="default-chat";
for(const name of ["workspace",".config/opencode",".codex",".claude",".local/bin"]) fs.mkdirSync(HOME+"/"+name,{recursive:true});
function seed(file,data){
 try {fs.writeFileSync(HOME+"/"+file,data,{flag:"wx",mode:0o600})}catch(e){if(e.code!=="EEXIST")throw e}
}
seed(".profile",'export PATH="$HOME/.local/bin:/opt/orca/bin:$PATH"\n');
seed(".config/opencode/opencode.json",JSON.stringify({model:"olares/"+model,small_model:"olares/"+model,autoupdate:false,provider:{olares:{npm:"@ai-sdk/openai-compatible",name:"Olares Router",options:{baseURL:ROUTER,apiKey:"olares"},models:{[model]:{name:"Olares Default Chat",tool_call:true}}}}},null,2));
seed(".codex/config.toml",'model_provider = "olares"\nmodel = "default-chat"\n[model_providers.olares]\nname = "Olares Router"\nbase_url = "'+ROUTER+'"\nwire_api = "responses"\nrequires_openai_auth = false\n');
seed(".claude/settings.json",JSON.stringify({env:{ANTHROPIC_BASE_URL:ROUTER.replace(/\/v1$/,""),ANTHROPIC_AUTH_TOKEN:"olares",ANTHROPIC_MODEL:model,ANTHROPIC_DEFAULT_OPUS_MODEL:model,ANTHROPIC_DEFAULT_SONNET_MODEL:model,ANTHROPIC_DEFAULT_HAIKU_MODEL:model,DISABLE_AUTOUPDATER:"1"}},null,2));
const tools=HOME+"/.local/orca-agents-0.180.0-2.1.357";
const bins=tools+"/node_modules";
process.env.PATH=HOME+"/.local/bin:"+process.env.PATH;
installOlares().catch(e=>console.error("Olares tools setup failed",e.code||e.name));
async function installAgent(pkg,name,target,prefix=tools){
 const dest=HOME+"/.local/bin/"+name;
 if(fs.existsSync(dest))return;
 try{
  if(!fs.existsSync(target))await run("npm",["install","--prefix",prefix,"--ignore-scripts","--no-fund","--no-audit","--fetch-retries=3",pkg],{timeout:900000});
  fs.accessSync(target,fs.constants.X_OK);
  fs.symlinkSync(target,dest);
  console.log(name,"installed");
 }catch(e){console.error(name,"installation failed",e.code)}
}
async function agents(){
 await installAgent("@openai/codex@0.180.0","codex",bins+"/.bin/codex");
 await installAgent("@anthropic-ai/claude-code@2.1.357","claude",bins+"/@anthropic-ai/claude-code-linux-x64/claude");
}
agents();
// Keep the modern app-server. Terminal users have a separate workspace-write CLI on kernels without user namespaces.
const landlock=HOME+"/.local/orca-landlock-0.110";
installAgent("@openai/codex@0.110.0","codex-landlock",landlock+"/node_modules/.bin/codex",landlock);
const cli="/opt/orca/bin/orca-ide";
const runtime=spawn(cli,["serve","--bind","127.0.0.1","--port","6768","--no-pairing","--refuse-public"],{cwd:HOME+"/workspace",stdio:["ignore","ignore","inherit"]});
runtime.once("exit",code=>process.exit(code??1));
for(const sig of ["SIGINT","SIGTERM"]) process.on(sig,()=>runtime.kill(sig));
const types={".html":"text/html; charset=utf-8",".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",".json":"application/json",".wasm":"application/wasm",".svg":"image/svg+xml",".webp":"image/webp",".woff":"font/woff",".woff2":"font/woff2",".png":"image/png",".ttf":"font/ttf",".jpg":"image/jpeg"};
const root="/opt/web";
const html=fs.readFileSync(root+"/web-index.html","utf8").replace('<div id="root"></div>','<div id="root"><div role="status" style="display:grid;place-items:center;min-height:90vh;font:16px system-ui;color:#617086">Orca · 正在连接工作区…</div></div>').replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/,'<link rel="modulepreload" href="$1"><script type="module" src="/start.mjs?v=012" data-app="$1"></script>');
if(!html.includes("data-app="))throw Error("Web entry changed");
function authorized(req){
 const h=req.headers;
 if(local)return h.host==="127.0.0.1:14173" && h.origin==="http://127.0.0.1:14173";
 return h["x-bfl-user"]===OWNER && h.origin==="https://"+h.host && h.host?.endsWith("."+ZONE);
}
let busy=false;
const server=http.createServer(async(req,res)=>{
 res.setHeader("Cache-Control","no-store");
 res.setHeader("Referrer-Policy","no-referrer");
 res.setHeader("X-Content-Type-Options","nosniff");
 const end=(status,body="")=>{res.writeHead(status);res.end(body)};
 const path=req.url.split("?")[0];
 if(path==="/healthz"){
  const s=net.connect(6768,"127.0.0.1",()=>{s.destroy();end(200,"OK")});s.on("error",()=>end(503));return
 }
 if(path==="/cli-login-hint"){
  if(req.method!=="POST"||req.headers["x-orca-hint"]!=="1"||!authorized(req))return end(403);
  try{
   const hint=await checkLogin(HOME,OWNER,ZONE);
   if(!hint)return end(204);
   res.setHeader("Content-Type","application/json");
   return end(200,JSON.stringify(hint));
  }catch{return end(503)}
 }
 if(path==="/pair"){
  if(req.method!=="POST"||req.headers["x-orca-pair"]!=="1"||!authorized(req))return end(403);
  if(busy)return end(429);
  busy=true;
  try{
   const {stdout}=await run(cli,["pair","--address","127.0.0.1","--json"],{timeout:12000});
   const code=stdout.match(/orca:\/\/pair\?code=([^"\s]+)/)?.[1];
   if(!code)throw Error("offer");
   const offer=JSON.parse(Buffer.from(decodeURIComponent(code),"base64url").toString());
   if(!offer.deviceToken||offer.scope!=="runtime")throw Error("scope");
   offer.endpoint=(local?"ws://":"wss://")+req.headers.host+"/runtime";
   end(200,Buffer.from(JSON.stringify(offer)).toString("base64url"));
  }catch(e){console.error("Pair unavailable",e.code??e.name);end(503)}finally{busy=false}
  return
 }
 if(!["GET","HEAD"].includes(req.method))return end(405);
 if(path==="/"||path==="/web-index.html"||path==="/reconnect"){res.setHeader("Content-Type",types[".html"]);return end(200,html)}
 const file=path==="/start.mjs"?"/opt/bridge/start.mjs":resolve(root,"."+path);
 if(file!=="/opt/bridge/start.mjs"&&!file.startsWith(root+"/"))return end(404);
 const stat=fs.statSync(file,{throwIfNoEntry:false});
 if(!stat?.isFile())return end(404);
 res.setHeader("Content-Type",types[extname(file)]||"application/octet-stream");
 const compress=stat.size>1400 && /\.(?:m?js|css|json|svg|wasm)$/.test(file) && /\bgzip\b/.test(req.headers["accept-encoding"]||"");
 res.setHeader("Vary","Accept-Encoding");
 if(compress)res.setHeader("Content-Encoding","gzip");
 else res.setHeader("Content-Length",stat.size);
 if(path.startsWith("/assets/"))res.setHeader("Cache-Control","private, max-age=31536000, immutable");
 if(req.method==="HEAD")return res.end();
 const stream=fs.createReadStream(file).on("error",()=>res.destroy());
 res.on("close",()=>stream.destroy());
 if(compress)stream.pipe(createGzip({level:4})).on("error",()=>res.destroy()).pipe(res);
 else stream.pipe(res);
});
server.on("upgrade",(req,s,head)=>{
 if(req.url.split("?")[0]!=="/runtime"||!authorized(req)||req.headers.upgrade?.toLowerCase()!=="websocket")return s.destroy();
 const upstream=net.connect(6768,"127.0.0.1",()=>{
  upstream.write("GET /"+req.url.slice(8)+" HTTP/1.1\r\nHost: 127.0.0.1:6768\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: "+req.headers["sec-websocket-key"]+"\r\n\r\n");
  if(head.length)upstream.write(head);
  s.pipe(upstream).pipe(s);
 });
 for(const [a,b] of [[upstream,s],[s,upstream]]){a.on("error",()=>b.destroy());a.on("close",()=>b.destroy())}
});
server.listen(8080,"0.0.0.0");








