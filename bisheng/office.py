import os, tempfile, subprocess as sp, json, secrets, pathlib, shutil, socket, time, signal, sys, re
P=pathlib.Path
tmp=P(tempfile.mkdtemp(prefix="ds-",dir="/tmp"))
os.environ.update(HOME=str(tmp),NODE_ENV="production-linux",NODE_CONFIG_DIR=str(tmp/"conf"),NODE_DISABLE_COLORS="1",PGHOST=str(tmp),PGUSER="ds",PGDATABASE="postgres")
pg="/usr/lib/postgresql/14/bin/"
src=P("/var/www/onlyoffice/documentserver")
cfg=P("/etc/onlyoffice/documentserver")
def call(*args):
 sp.run(args,check=True,stdout=sp.DEVNULL)
jobs=[]
def start(name,args,cwd=tmp):
 f=open(tmp/(name+".log"),"w")
 p=sp.Popen(args,cwd=cwd,stdout=f,stderr=sp.STDOUT,start_new_session=True)
 jobs.append((name,p))
 print("started",name,flush=True)
def wait(port):
 for i in range(90):
  for n,p in jobs:
   if p.poll()!=None:raise RuntimeError(n+" exited "+str(p.returncode))
  try:socket.create_connection(("127.0.0.1",port),timeout=0.5).close();return
  except OSError:time.sleep(1)
 raise RuntimeError("not ready "+str(port))
def stop(*args):
 for name,p in reversed(jobs):
  if p.poll()==None:os.killpg(p.pid,signal.SIGTERM)
 sys.exit(0)
signal.signal(signal.SIGTERM,stop)
call(pg+"initdb","-D",tmp/"pg","-U","ds","-E","UTF8","--locale=C","--auth-local=peer","--auth-host=scram-sha-256")
start("postgres",[pg+"postgres","-D",tmp/"pg","-k",tmp,"-h","127.0.0.1","-p","5432"])
wait(5432)
pw=secrets.token_hex(20)
sp.run([pg+"psql","-v","ON_ERROR_STOP=1"],input=("CREATE ROLE onlyoffice LOGIN PASSWORD '"+pw+"';\nCREATE DATABASE onlyoffice OWNER onlyoffice;\n").encode(),check=True)
os.environ["PGPASSWORD"]=pw
call(pg+"psql","-h","127.0.0.1","-U","onlyoffice","-d","onlyoffice","-v","ON_ERROR_STOP=1","-f",src/"server/schema/postgresql/createdb.sql")
del os.environ["PGPASSWORD"]
os.environ.update(RABBITMQ_MNESIA_BASE=str(tmp/"mq"),RABBITMQ_LOG_BASE=str(tmp),RABBITMQ_PID_FILE=str(tmp/"mq.pid"),RABBITMQ_CONFIG_FILE=str(tmp/"rabbitmq"),RABBITMQ_ENABLED_PLUGINS_FILE=str(tmp/"plugins"),RABBITMQ_SERVER_ADDITIONAL_ERL_ARGS="+S 2:2",ERL_EPMD_ADDRESS="127.0.0.1",RABBITMQ_NODENAME="rabbit@localhost")
(tmp/"rabbitmq.conf").write_text("listeners.tcp.1 = 127.0.0.1:5672\ndistribution.listener.interface = 127.0.0.1\n")
start("rabbit",[str(next(P("/usr/lib/rabbitmq/lib").glob("*/sbin/rabbitmq-server")))])
start("redis",["redis-server","--bind","127.0.0.1","--dir",str(tmp)])
wait(5672);wait(6379)
shutil.copytree(cfg,tmp/"conf",copy_function=shutil.copyfile)
local=tmp/"conf/local.json"
d=json.loads(local.read_text())
co=d["services"]["CoAuthoring"]
co["sql"].update(type="postgres",dbHost="127.0.0.1",dbPort=5432,dbName="onlyoffice",dbUser="onlyoffice",dbPass=pw)
d['rabbitmq']['url']='amqp://guest:guest@127.0.0.1:5672'
enabled=os.environ.get("JWT_ENABLED","true").lower()=="true"
co["token"]["enable"].update(browser=enabled,request=dict(inbox=enabled,outbox=enabled))
jwt=secrets.token_hex(28)
for item in co["secret"].values():item["string"]=jwt
d["storage"]["fs"]["secretString"]=secrets.token_hex(24)
local.write_text(json.dumps(d))
for sub,exe in [("DocService","docservice"),("FileConverter","converter")]:
 base=src/"server"/sub
 start(exe,[base/exe],base)
wait(8000)
inc=tmp/"includes"
inc.mkdir()
for q in P("/etc/nginx/includes").glob("*.conf"):
 (inc/q.name).write_text(q.read_text().replace("/var/log/onlyoffice/documentserver/nginx.error.log","/dev/stderr"))
ng=(cfg/"nginx/ds.conf").read_text().replace("/etc/nginx/includes",str(inc)).replace(":80;",":8080;").replace(":80 default",":8080 default")
(tmp/"nginx.conf").write_text("worker_processes 1; pid "+str(tmp)+"/nginx.pid; error_log /dev/stderr; events {} http { include /etc/nginx/mime.types; access_log off; "+''.join(x+"_temp_path "+str(tmp)+"/"+x+"; " for x in ("proxy","client_body","fastcgi","uwsgi","scgi"))+ng+"\n}\n")
start("nginx",["nginx","-p",tmp,"-c",tmp/"nginx.conf","-g","daemon off;"])
try:wait(8080)
except RuntimeError:
 print((tmp/"nginx.log").read_text()[-450:])
 raise
while True:
 for n,p in jobs:
  if p.poll()!=None:raise RuntimeError(n+" exited")
 time.sleep(2)
