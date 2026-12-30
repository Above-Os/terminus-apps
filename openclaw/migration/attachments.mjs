// Run offline in the imported profile, before the Gateway opens its store.
import { lstatSync, realpathSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';

function regular(path) {
  try {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    return stat?.isFile() && stat.nlink === 1 && realpathSync(path) === resolve(path);
  } catch (err) {
    if (['ENOENT', 'ENOTDIR', 'ENAMETOOLONG', 'ELOOP'].includes(err.code)) return false;
    throw err;
  }
}

// Use the persistent attachment copy instead of a temporary staging name.
// Match the collision handling in prepare_workspace().
const id = readFileSync('.offline-id', 'utf8');
if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid import ID');
const alternate = 'imported-attachments-' + id.slice(0, 20);
const folder = lstatSync('workspace/' + alternate, { throwIfNoEntry: false })?.isDirectory()
  ? alternate : 'imported-attachments';

// Only change the model projection. Keep visible messages and media:// URLs intact.
const manual = /(?<![^\s"'‘“(\x60\[：])\/home\/node\/\.openclaw\/media\/inbound\/([\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N}_.-]{0,254})(?=$|[\s"'’”\x60,;!?，。；！、？）)\]}])/gu;

function remap(text) {
  return text.replace(manual, (full, name) => {
    // Require a direct child in both stores. Never resolve by basename alone.
    const suffix = name.endsWith('.') ? '.' : '';
    const file = suffix ? name.slice(0, -1) : name;
    if (suffix && regular('media/inbound/' + name)) return full;
    const copy = folder + '/' + file;
    return regular('media/inbound/' + file) && regular('workspace/' + copy) ? copy + suffix : full;
  });
}

const legacy = /^(\[media attached: )\/home\/node\/\.openclaw\/workspace\/(media\/inbound\/openclaw-staged-[\da-f-]{36}\/input-([\w.-]+))(?= \([^)\n]+\) \| media:\/\/inbound\/\3(?: |]))/gm;
function corrected(message) {
  const meta = message?.__openclaw;
  const hint = meta?.modelPromptProjection;
  if (message?.role !== 'user' || typeof message.content !== 'string') return;
  if (meta !== undefined && (!meta || typeof meta !== 'object' || Array.isArray(meta))) return;
  if (hint !== undefined && (hint?.version !== 1 || typeof hint.text !== 'string')) return;
  const text = hint?.text ?? message.content;
  if (text === message.content) {
    const mapped = remap(text);
    if (mapped !== text) return mapped;
    return;
  }
  if (!Array.isArray(meta.media)) return;
  const boundary = text.indexOf('\n' + message.content);
  if (boundary < 0) return;
  const header = text.slice(0, boundary);
  const fixed = header.replace(legacy, (full, label, relative, name) => {
    if (!meta.media.some(m => m?.url === 'media://inbound/' + name)) return full;
    if (name === '.' || name === '..') return full;
    const copy = folder + '/' + name;
    for (const path of [copy, relative]) {
      if (regular('workspace/' + path)) return label + 'workspace path for read: ' + path;
    }
    return full;
  });
  const mapped = fixed + '\n' + remap(message.content) + text.slice(boundary + 1 + message.content.length);
  if (mapped !== text) return mapped;
}

const store = 'agents/main/agent/openclaw-agent.sqlite';
if (!regular(store)) throw new Error('Missing or unsafe imported store');
const db = new DatabaseSync(store);
try {
  db.exec('PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE');
  const rows = db.prepare(
    "SELECT session_id, seq, event_json, event_zstd FROM transcript_events WHERE message_role='user' " +
    "AND (instr(event_json, '/home/node/.openclaw/workspace/media/inbound/') OR " +
    "instr(event_json, '/home/node/.openclaw/media/inbound/') OR event_zstd IS NOT NULL)");
  const patch = db.prepare("SELECT json_set(?, '$.message.__openclaw.modelPromptProjection.version', 1, '$.message.__openclaw.modelPromptProjection.text', ?) AS body");
  const save = db.prepare('UPDATE transcript_events SET event_json=?, event_zstd=?, event_utf8_bytes=? WHERE session_id=? AND seq=?');
  let count = 0;
  for (const row of rows.iterate()) {
    const raw = row.event_json ?? zstdDecompressSync(row.event_zstd, { maxOutputLength: 4194304 }).toString();
    const text = corrected(JSON.parse(raw).message);
    if (text === undefined) continue;
    const { body } = patch.get(raw, text);
    save.run(row.event_zstd ? null : body, row.event_zstd ? zstdCompressSync(body) : null,
             Buffer.byteLength(body), row.session_id, row.seq);
    count++;
  }
  db.exec('COMMIT');
  console.log('Updated migrated attachment hints:', count);
} finally {
  db.close();
}
