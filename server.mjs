// Agent hive: a small local page that shows the Claude agents working on this PC.
//   node server.mjs [port]
// It only reads the logs Claude Code already writes. It never talks to the agents, and only this PC can open it.
// No packages. It works only when the page asks, and reads only what is new in a file.
import { createServer } from 'node:http';
import { closeSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.argv[2] ?? 4190), HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(homedir(), '.claude', 'projects');
const HOUR = 3_600_000, RECENT = 12 * HOUR, QUIET = 25 * 60_000, FIRST_READ = 160_000, MOST = 600_000;

const list = (dir) => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const stat = (file) => { try { return statSync(file); } catch { return null; } };

/** New whole lines of a file since the last look. A first look starts near the end. */
const marks = new Map();
function newLines(file, all = false) {
  const s = stat(file); if (!s) return [];
  let m = marks.get(file);
  if (!m || s.size < m.at) marks.set(file, m = { at: all ? 0 : Math.max(0, s.size - FIRST_READ), rest: '', cut: !all && s.size > FIRST_READ });
  if (s.size === m.at) return [];
  if (!all && s.size - m.at > MOST) { m.at = s.size - FIRST_READ; m.rest = ''; m.cut = true; }
  const buf = Buffer.allocUnsafe(s.size - m.at), fd = openSync(file, 'r');
  let n; try { n = readSync(fd, buf, 0, buf.length, m.at); } finally { closeSync(fd); }
  m.at += n;
  const lines = (m.rest + buf.toString('utf8', 0, n)).split('\n');
  m.rest = lines.pop();
  if (m.cut) { lines.shift(); m.cut = false; }
  return lines;
}

const READS = /^(read|looks?|find|list|show|print|check|see|search|count|compare|view|open|inspect|locate|get|grep|examine|review)/i;
const WRITES = /^(write|add|create|save|make|edit|change|fix|mend|replace|update|put|insert|remove|move|copy|append)/i;
const short = (t, n = 110) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

/** A command without a description: which program it starts, never its text. */
function plain(command) {
  const word = String(command ?? '').split(/<<|\bpython3? -c/)[0].split(/&&|\|\||[;|\n]/).map((s) => s.trim().split(/\s+/)[0]).find((w) => /^[\w.-]+$/.test(w) && !/^(cd|echo|set|export|sleep|for|if|while|do|then)$/i.test(w));
  if (!word) return { place: 'run', kind: 'run', text: '' };
  return /^(cat|head|tail|sed|grep|rg|ls|find|wc|awk|Get-\w+)$/i.test(word) ? { place: 'read', kind: /^(grep|rg|find)$/i.test(word) ? 'find' : 'code', text: '' } : { place: 'run', kind: /^(vitest|tsc|jest)$/i.test(word) ? 'test' : 'run', text: '', name: word };
}

const PIC = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
const fileKind = (f) => PIC.test(f) || /\.svg$/i.test(f) ? 'picture' : /\.(md|txt|pdf|docx?|rtf|log)$/i.test(f) ? 'notes' : /\.(json|jsonl|csv|xlsx?|db|sqlite|ya?ml|toml)$/i.test(f) ? 'data' : 'code';
/** What a described command is about, for its picture. */
function wordKind(d, place) {
  if (/\b(tests?|suite|vitest|type ?checks?|types|prove|verify)\b/i.test(d)) return 'test';
  if (/\b(pictures?|screenshots?|shots?|images?|photos?|icons?|draws?|render)\b/i.test(d)) return 'picture';
  if (/\b(find|search|look for|locate|grep|where)\b/i.test(d)) return 'find';
  if (/\b(records?|database|json|table|sizes?|counts?|list)\b/i.test(d)) return 'data';
  if (place === 'write') return 'write';
  if (place === 'run') return 'run';
  return /\b(notes?|plans?|spec|docs?|brief|decisions?|pitch|board|words|design|facts|readme|rules)\b/i.test(d) ? 'notes' : 'code';
}

/** A tool call as a place in the hive, a kind (its picture) and a few plain words. */
function step(name, input = {}) {
  const file = input.file_path ? basename(String(input.file_path)) : '';
  if (name === 'Bash' || name === 'PowerShell') { if (!input.description) return plain(input.command); const d = short(input.description); const place = READS.test(d) ? 'read' : WRITES.test(d) ? 'write' : 'run'; return { place, kind: wordKind(d, place), text: d }; }
  if (name === 'Read') return { place: 'read', kind: fileKind(file), name: file, text: '', path: PIC.test(file) ? String(input.file_path) : undefined };
  if (name === 'Grep' || name === 'Glob') return { place: 'read', kind: 'find', text: '', name: short(input.pattern, 60) };
  if (name === 'Edit') return { place: 'write', kind: 'change', text: '', name: file };
  if (name === 'Write') return { place: 'write', kind: 'write', text: '', name: file };
  if (name === 'StructuredOutput' || name === 'SubagentHandback') return { place: 'write', kind: 'hand', text: '' };
  if (name === 'WebSearch') return { place: 'web', kind: 'web', text: short(input.query, 80) };
  if (name === 'WebFetch') { let site = ''; try { site = new URL(input.url).hostname.replace(/^www\./, ''); } catch { /* not an address */ } return { place: 'web', kind: 'web', text: '', name: site }; }
  if (name === 'Agent') return { place: 'web', kind: 'helper', text: short(input.description) };
  return { place: 'read', kind: 'run', text: '', name: name.replace(/^mcp__.*__/, '').replace(/_/g, ' ') };
}

const agents = new Map(); // id -> what the page gets, plus the file
function readAgent(a) {
  const s = stat(a.file); if (!s) return;
  a.seen = s.mtimeMs; a.from ??= s.birthtimeMs;
  for (const line of newLines(a.file)) {
    let row; try { row = JSON.parse(line); } catch { continue; }
    const c = row.message?.content;
    if (row.type === 'user') { a.thinking = true; a.handed = a.handing; continue; }
    if (row.type !== 'assistant' && row.message?.role !== 'assistant') continue;
    a.ended = row.message.stop_reason === 'end_turn';
    for (const part of Array.isArray(c) ? c : []) if (part.type === 'tool_use') {
      const st = step(part.name, part.input);
      a.thinking = false; a.place = st.place; a.handing = part.name === 'StructuredOutput' || part.name === 'SubagentHandback';
      a.mix.push(st.place); if (a.mix.length > 60) a.mix.shift();
      const was = a.steps.at(-1);
      if (!was || was.kind !== st.kind || was.text !== st.text || was.name !== st.name) { a.n = (a.n ?? 0) + 1; if (st.path) a.pics.set(a.n, st.path); delete st.path; a.steps.push({ ...st, n: a.n, pic: a.pics.has(a.n) }); }
      if (a.steps.length > 5) a.pics.delete(a.steps.shift().n);
    }
  }
}
function meet(id, file, more) {
  let a = agents.get(id);
  if (!a) {
    let meta = {}; try { meta = JSON.parse(readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8')); } catch { /* not written yet */ }
    agents.set(id, a = { id, file, label: meta.description || 'A helper', phase: meta.workflowPhase || '', model: meta.model || '', place: 'read', steps: [], mix: [], pics: new Map(), thinking: true, done: false, seen: 0 });
  }
  return Object.assign(a, more);
}

let dirs = [], dirsAt = 0;
function look() {
  const now = Date.now();
  if (now - dirsAt > 15_000) {
    dirsAt = now; dirs = [];
    for (const p of list(ROOT)) if (p.isDirectory()) for (const s of list(join(ROOT, p.name))) if (s.isDirectory()) {
      const sub = join(ROOT, p.name, s.name, 'subagents');
      if (stat(sub)) dirs.push({ dir: sub, flow: false });
      for (const w of list(join(sub, 'workflows'))) {
        const dir = join(sub, 'workflows', w.name), j = stat(join(dir, 'journal.jsonl'));
        if (j && now - Math.max(j.mtimeMs, stat(dir)?.mtimeMs ?? 0) < RECENT) dirs.push({ dir, flow: true });
      }
    }
  }
  for (const { dir, flow } of dirs) {
    if (flow) for (const line of newLines(join(dir, 'journal.jsonl'), true)) {
      let r; try { r = JSON.parse(line); } catch { continue; }
      if (!r.agentId) continue;
      if (r.type === 'started') meet(r.agentId, join(dir, `agent-${r.agentId}.jsonl`), { label: r.label || 'agent', phase: r.phase || '', done: false });
      else { const a = agents.get(r.agentId); if (a) { a.done = true; a.at = stat(a.file)?.mtimeMs ?? now; } }
    } else for (const f of list(dir)) if (/^agent-.*\.jsonl$/.test(f.name)) {
      const file = join(dir, f.name), id = f.name.slice(6, -6);
      if (agents.has(id) || now - (stat(file)?.mtimeMs ?? 0) < QUIET) meet(id, file, { loose: true });
    }
  }
  const out = [];
  for (const a of agents.values()) {
    if (!a.done) { readAgent(a); if (a.loose && (a.ended || a.handed) && now - a.seen > 20_000) { a.done = true; a.at = a.seen; } }
    if (a.done ? now - (a.at ?? 0) > RECENT : now - a.seen > QUIET) { if (a.done || now - a.seen > RECENT) { agents.delete(a.id); marks.delete(a.file); } continue; }
    const { file, loose, ended, handed, handing, pics, n, mix, ...rest } = a;
    rest.mix = {}; for (const m of mix) rest.mix[m] = (rest.mix[m] ?? 0) + 1;
    out.push(rest);
  }
  return { now, agents: out };
}

const page = join(HERE, 'hive.html');
createServer((req, res) => {
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (host !== '127.0.0.1' && host !== 'localhost') { res.writeHead(403).end(); return; }
  const send = (type, body) => res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' }).end(body);
  try {
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/agents') send('application/json', JSON.stringify(look()));
    else if (path.startsWith('/pic/')) { // only a picture an agent on the page is looking at, named by its number, never by a path
      const [, , id, n] = path.split('/'), file = agents.get(id)?.pics.get(Number(n)), s = file && stat(file);
      if (!s || !s.isFile() || s.size > 12_000_000) res.writeHead(404).end(); else send(`image/${file.split('.').pop().toLowerCase().replace('jpg', 'jpeg')}`, readFileSync(file));
    } else if (path === '/') send('text/html; charset=utf-8', readFileSync(page));
    else res.writeHead(404).end();
  } catch (e) { console.error(e); res.writeHead(500).end(); }
}).listen(PORT, '127.0.0.1', () => console.log(`The hive is at http://127.0.0.1:${PORT}`));
