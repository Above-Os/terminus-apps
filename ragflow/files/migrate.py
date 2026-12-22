from pathlib import Path as P
import os,stat,shutil,hashlib,json,sys,time
os.umask(0o077)
base=P('/vault')
base.chmod(0o700)
temp=base/'pending'
original=base/'v0'
gate=P('/test')
roots=['minio','es','infinity','redis']
def require(ok,why):
 if not ok:raise RuntimeError(why)
def checkspace(size,files,where=base):
 s=os.statvfs(where)
 free=s.f_bavail*s.f_frsize
 print('available',free,'required',size,flush=True)
 require(free>=size and (not s.f_files or s.f_favail>files+4096),'Insufficient free disk space or inodes before migration')
def scan(p,hashes=False):
 out={}
 def visit(d):
  for f in d.iterdir():
   s=f.lstat()
   if stat.S_ISDIR(s.st_mode):visit(f)
   else:
    require(stat.S_ISREG(s.st_mode) and os.access(f,os.R_OK),'Unsupported or unreadable legacy file')
    out[str(f.relative_to(p))]=[s.st_size,s.st_mtime_ns] if not hashes else [s.st_size,digest(f)]
 visit(p)
 return out
def digest(f):
 with f.open('rb') as fd:return hashlib.file_digest(fd,'sha256').hexdigest()
def state():
 return {r:scan(P('/old')/r) for r in roots}
def flush(p):
 for root,dirs,files in os.walk(p,topdown=False):
  for name in files+['']:
   fd=os.open(os.path.join(root,name),os.O_RDONLY)
   try:os.fsync(fd)
   finally:os.close(fd)
def commit(p,name):
 flush(p)
 p.rename(base/name)
 fd=os.open(base,os.O_RDONLY);os.fsync(fd);os.close(fd)
def begin():
 rows=int((gate/'rows').read_text())
 version=(gate/'version').read_text().strip()
 complete=P('/logs/.start-final/ready').is_file()
 if complete:
  require(rows and version=='final' and (P('/next/store/.minio.sys/format.json')).is_file() and (P('/index')/'_state').is_dir(),'Final storage inconsistent')
  return 'resume'
 require(not P('/logs/.start-final').exists() and not (base/'started').exists(),'Interrupted migration. Preserve originals and restore the verified snapshot before retry.')
 if not rows:
  require(not any(base.iterdir()) and not any(any((P('/old')/r).iterdir()) for r in roots) and not any(P('/index').iterdir()) and not any(P('/next').iterdir()),'Existing files but empty database')
  checkspace(2**30,0)
  return 'fresh'
 require(version=='v0.27.2','Unrecognized source database')
 time.sleep(35)
 if temp.exists():shutil.rmtree(temp)
 files=state()
 require('.minio.sys/format.json' in files['minio'] and 'node.lock' in files['es'] and any('segments_' in f for f in files['es']),'Incomplete source storage')
 n=sum(map(len,files.values()))
 size=sum(((s+4095)//4096)*4096 for r in files.values() for s,_ in r.values())
 need=2*size+6*int((gate/'bytes').read_text())+n*8192+2**30
 checkspace(need,2*n)
 if original.exists():
  require(scan(original,True)==json.loads((base/'v0.json').read_text()),'Backup verification failed')
 else:
  temp.mkdir()
  (gate/'inventory').write_text(json.dumps(files))
 return 'legacy'
if sys.argv[1]=='plan':
 mode=begin();(gate/'plan').write_text(mode);print('plan',mode)
elif (gate/'plan').read_text()=='legacy':
 if sys.argv[1]=='snapshot':
  try:
   if not original.exists():
    require(state()==json.loads((gate/'inventory').read_text()),'Source changed during backup')
    for r in roots:
     src=P('/old')/r
     shutil.copytree(src,temp/r,copy_function=shutil.copyfile,symlinks=True)
     require(scan(src,True)==scan(temp/r,True),'Backup checksum mismatch')
    require(state()==json.loads((gate/'inventory').read_text()),'Legacy files changed')
    (base/'v0.json').write_text(json.dumps(scan(temp,True)))
    flush(base);commit(temp,'v0')
   require(scan(original,True)==json.loads((base/'v0.json').read_text()),'Invalid backup')
   for r in roots:require(scan(P('/old')/r,True)==scan(original/r,True),'Stale backup')
   for r,target in [('es',P('/index')),('minio',P('/next/store'))]:
    if target.is_symlink():raise RuntimeError('Refusing a symbolic link at the migration destination')
    if target.exists() and any(target.iterdir()):require(scan(target,True)==scan(original/r,True),'Partial or unexpected working copy. Stop and verify the backup before retrying.')
    else:shutil.copytree(original/r,target,dirs_exist_ok=True,copy_function=shutil.copyfile)
    require(scan(target,True)==scan(original/r,True),'Working data mismatch')
    flush(target)
   print('verified checkpoint and working sets',len(scan(original)))
  finally:
   if temp.is_dir():shutil.rmtree(temp)
 elif sys.argv[1]=='commit':
  require(digest(base/'check.sql')==digest(original/'db.sql'),'MySQL changed during snapshot')
  (base/'check.sql').unlink()
  (base/'started').mkdir()
  fd=os.open(base,os.O_RDONLY);os.fsync(fd);os.close(fd)
  print('consistent SQL confirmed')
