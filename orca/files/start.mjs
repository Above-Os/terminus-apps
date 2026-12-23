function fixBrand(){
 for(const el of document.querySelectorAll('img[alt^="Orca "],img[alt^="Orca标"],img[class*="size-12"]')){
  if(el.dataset.brand || !(el.alt?.startsWith("Orca ") || el.parentElement?.nextElementSibling?.textContent==="ORCA"))continue;
  if(!el.classList.contains("size-12") || !el.parentElement?.classList.contains("size-20"))continue;
  const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");
  svg.setAttribute("viewBox","6.666667 70.666669 318.60232 202.66667");
  svg.setAttribute("role","img");
  svg.setAttribute("aria-label",el.alt);
  svg.setAttribute("class",el.className);
  path.setAttribute("fill","white");
  path.setAttribute("d","m 177.81311,248.33334 c 23.82304,-41.29793 40.54045,-66.84626 49.51207,-75.66667 6.81685,-6.70196 10.07373,-8.7374 20.07265,-12.54475 34.57822,-13.16655 61.04674,-26.78733 72.37222,-37.24295 9.62924,-8.88966 9.34286,-9.01142 -23.43671,-9.964 -35.71756,-1.03796 -43.72989,0.42119 -62.17546,11.323 -16.72118,9.88265 -34.20103,30.11225 -42.74704,49.47157 -2.57353,5.82985 -14.81294,44.3056 -27.96399,87.90747 -2.86036,9.48343 -3.02466,11.71633 -0.86213,11.71633 0.44382,0 7.29659,-11.25 15.22839,-25 z m -65.14644,-8.32267 C 120,239.3326 130.5,237.50979 136,235.95998 c 5.5,-1.5498 12.25,-3.13783 15,-3.52895 2.75,-0.39111 5,-0.95485 5,-1.25275 0,-0.29789 2.15135,-7.58487 4.78078,-16.19328 8.49209,-27.80201 12.21334,-40.41629 21.13747,-71.65166 4.81891,-16.86667 11.23502,-39.185 14.25802,-49.596301 5.12803,-17.66103 5.74763,-23.07037 2.64253,-23.07037 -1.84887,0 -4.07048,6.908293 -16.72243,52.000001 -21.78975,77.65896 -20.80806,74.74393 -26.84794,79.72251 -7.5925,6.25838 -25.03916,14.82524 -36.10856,17.73044 -17.0947,4.48656 -33.410599,3.86724 -53.116765,-2.01622 -18.569242,-5.54403 -23.142662,-5.80284 -33.639754,-1.9037 -5.875424,2.18242 -9.864152,5.04363 -16.716684,11.99127 -4.95,5.0187 -9.0000001,10.02884 -9.0000001,11.13364 0,1.75174 5.9276921,2.00299 46.3333351,1.96383 25.483334,-0.0247 52.333338,-0.59969 59.666668,-1.27777 z M 252.69513,104.63708 c 12.18267,-3.48651 15.77304,-7.895503 9.63821,-11.835773 -10.19296,-6.546726 -36.19849,-1.77301 -41.19436,7.561863 -1.2556,2.3461 -0.98698,3.2037 1.68353,5.375 2.69471,2.19098 4.59991,2.47691 12.53928,1.88189 5.14899,-0.3859 12.94899,-1.72824 17.33334,-2.98298 z");
  svg.appendChild(path);
  el.dataset.brand="true";
  el.style.display="none";
  el.after(svg);
 }
}
const brandObserver=new MutationObserver(items=>{
 if(items.some(item=>Array.from(item.addedNodes).some(n=>n.nodeType===1 && (n.tagName==="IMG" || n.querySelector("img")))))fixBrand();
});
brandObserver.observe(document.body,{childList:true,subtree:true});
const app=document.querySelector("script[data-app]").dataset.app;
async function start(){
 if(!localStorage.getItem("orca.web.runtimeEnvironment.v1")||location.pathname==="/reconnect"){
   const r=await fetch("/pair",{method:"POST",headers:{"X-Orca-Pair":"1"},cache:"no-store"});
   if(!r.ok)throw Error(String(r.status));
   history.replaceState(null,"","/#pairing="+encodeURIComponent(await r.text()));
 }
 await import(app);
 loginGuide().catch(()=>{});
}
async function loginGuide(){
 let card, timer, pending=false, failures=0;
 const key="orca.cli.later.v1";
 if(sessionStorage.getItem(key))return;
 function stop(){
  clearTimeout(timer);
  window.removeEventListener("focus",check);
  card?.remove();
 }
 function show(id){
  card=document.createElement("aside");
  card.setAttribute("aria-label","Olares CLI 登录引导");
  card.style.cssText="position:fixed;z-index:1000;right:14px;bottom:36px;max-width:calc(100vw - 28px)";
  const shadow=card.attachShadow({mode:"open"});
  shadow.innerHTML=`<style>
   section{font:14px/1.55 system-ui,sans-serif;width:354px;max-width:100%;box-sizing:border-box;border:1px solid #d6dfeb;background:#fff;color:#19273a;border-radius:14px;padding:17px;box-shadow:0 8px 30px #081d3920}
   strong{font-size:16px} p{margin:7px 0;color:#526177}
   code{display:block;overflow-wrap:anywhere;user-select:all;background:#f1f5fa;padding:10px;border-radius:7px;font:13px/1.5 monospace}
   footer{display:flex;justify-content:flex-end;gap:6px;margin-top:14px}
   button{border:0;background:transparent;color:inherit;cursor:pointer;padding:7px 11px;font:inherit;border-radius:7px}
   button:hover{background:#e9eff9} #copy,#mini{background:#235bc9;color:white} #copy:hover,#mini:hover{background:#16469e}
   [hidden]{display:none}
   @media(prefers-color-scheme:dark){section{background:#20252d;color:#eef3ff;border-color:#414b59}p{color:#c2cede}code,button:hover{background:#303a48}}
  </style><section>
   <strong>登录 Olares CLI</strong>
   <p>要在 Orca 中管理应用或集群，请在工作区终端粘贴以下命令并按回车，按提示输入密码。</p>
   <code></code>
   <p>登录后，工作区内的编程助手也能使用你的 CLI 权限。仅制作 Chart 可以跳过。</p>
   <footer><button id="later">稍后再说</button><button id="copy">复制登录命令</button></footer>
  </section><button id="mini" hidden>已复制 · 查看登录步骤</button>`;
  const el=s=>shadow.querySelector(s);
  const command="olares-cli profile login --olares-id "+id;
  el("code").textContent=command;
  el("#later").onclick=()=>{stop();sessionStorage.setItem(key,"1")};
  el("#copy").onclick=async()=>{
   try{
    await navigator.clipboard.writeText(command);
    el("section").hidden=true;el("#mini").hidden=false;
   }catch{el("#copy").textContent="请手动复制上方命令"}
  };
  el("#mini").onclick=()=>{el("section").hidden=false;el("#mini").hidden=true};
  document.body.append(card);
 }
 async function check(){
  if(pending)return;
  clearTimeout(timer);
  pending=true;
  try{
   if(!document.hidden){
    const r=await fetch("/cli-login-hint",{method:"POST",headers:{"X-Orca-Hint":"1"},cache:"no-store"});
    if(r.status===204)return stop();
    if(!r.ok)throw Error();
    const {id}=await r.json();
    if(!card)show(id);
    failures=0;
   }
  }catch{if(++failures>30)return stop()}
  finally{pending=false}
  timer=setTimeout(check,card?10000:5000);
 }
 window.addEventListener("focus",check);
 await check();
}
start().catch(e=>{
 document.body.textContent="Orca 暂时无法连接 ("+e.message+")  ";
 const retry=document.createElement("button");
 retry.textContent="重新连接";
 retry.onclick=()=>location.reload();
 document.body.append(retry);
});


