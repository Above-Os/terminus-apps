import fs from "node:fs";
import {createHash} from "node:crypto";
import {execFile} from "node:child_process";
import {promisify} from "node:util";

const run = promisify(execFile);
export function loginHint(owner,zone,output) {
  const labels=zone.toLowerCase().split(".");
  if (labels.length<3 || labels.some(x=>! /^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(x)) ||
      labels.shift()!==owner) return null;
  const id=owner+"@"+labels.join(".");
  if (/^no profiles configured\./im.test(output)) return {id};
  if (!/NAME\s+OLARES-ID\s+STATUS/i.test(output)) return null;
  const rows=output.split(/\r?\n/).filter(line=>line.includes("@"));
  if (!rows.length) return null;
  for (const row of rows) {
    const fields=row.trim().split(/\s+/);
    const index=fields.findLastIndex(s=>s.includes("@"));
    if (fields[index].toLowerCase()===id || fields[0]==="*") {
      if (!["never","invalidated"].includes(fields[index+1])) return null;
    }
  }
  return {id};
}

export async function checkLogin(home,owner,zone) {
  const {stdout,stderr}=await run(home+"/.local/bin/olares-cli",["profile","list"],{timeout:5000});
  return loginHint(owner,zone,stdout+"\n"+stderr);
}
const version = "1.12.7-cli.10";
const digest = "490836839867ca5e812f763bb1202e40fee06c1edf6f2cee3ef986025eac09be";

function link(source, target) {
  try { fs.symlinkSync(source, target); }
  catch (err) {
    if (err.code !== "EEXIST") throw err;
    if (!fs.lstatSync(target).isSymbolicLink() || fs.readlinkSync(target) !== source)
      console.warn("Olares tools: preserving existing entry", target);
  }
}

export async function installOlares() {
  const home = process.env.HOME;
  if (process.getuid() !== 1000 || home !== "/home/node" || process.arch !== "x64")
    throw new Error("Unexpected Olares tools runtime");
  const base = home + "/.local/share/orca-olares";
  const dir = base + "/" + version;
  fs.mkdirSync(base, {recursive:true});
  if (!fs.existsSync(dir)) {
    const tmp = fs.mkdtempSync(base + "/stage-");
    try {
      const archive = tmp + "/cli.tgz";
      await run("curl", ["-q","-fsSL","--proto","=https","--retry","5","--retry-all-errors",
        "--connect-timeout","15","--max-time","120","--retry-max-time","300",
        "-o",archive,"https://cdn.olares.com/olares-cli-v"+version+"_linux_amd64.tar.gz"]);
      if (createHash("sha256").update(fs.readFileSync(archive)).digest("hex") !== digest)
        throw Object.assign(new Error("CLI checksum mismatch"), {code:"CHECKSUM"});
      await run("tar", ["-xzf",archive,"-C",tmp,"olares-cli"]);
      fs.unlinkSync(archive);
      fs.chmodSync(tmp+"/olares-cli",0o755);
      // Keep the bundled installer away from user-managed skill directories.
      await run(tmp+"/olares-cli", ["skills","install"], {env:{HOME:tmp,PATH:process.env.PATH}});
      fs.renameSync(tmp,dir);
    } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
  }
  const skills = dir + "/.agents/skills";
  const names = fs.readdirSync(skills).filter(n=>n.startsWith("olares-") && fs.existsSync(skills+"/"+n+"/SKILL.md"));
  if (!names.includes("olares-chart")) throw new Error("Olares skills unavailable");
  fs.mkdirSync(home+"/.local/bin",{recursive:true});
  link(dir+"/olares-cli",home+"/.local/bin/olares-cli");
  for (const folder of [".agents",".codex",".claude",".config/opencode"]) {
    const target = home+"/"+folder+"/skills";
    fs.mkdirSync(target,{recursive:true});
    for (const name of names) link(skills+"/"+name,target+"/"+name);
  }
  console.log("Olares tools ready",version,names.length,"skills");
}
