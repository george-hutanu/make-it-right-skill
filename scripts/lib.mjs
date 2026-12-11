// lib.mjs: helpers shared by run.mjs and verify.mjs. No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

export class Fail extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}
export const usage = (message) => {
  throw new Fail(message, 64);
};
export const out = (line) => console.log(line);
export const home = () => process.env.MIR_HOME || path.join(os.homedir(), 'make-it-right');
export const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
export const now = () => new Date().toISOString();
export const readText = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};
export const readRun = (d) => JSON.parse(fs.readFileSync(path.join(d, 'run.json'), 'utf8'));
export const saveRun = (d, j) => fs.writeFileSync(path.join(d, 'run.json'), `${JSON.stringify(j, null, 2)}\n`);
export const log = (d, line) => fs.appendFileSync(path.join(d, 'LOG.md'), `${now()} ${line}\n`);

export function repoName(flags) {
  if (flags.repo) return flags.repo;
  const p = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  return path.basename(p.status === 0 ? p.stdout.trim() : process.cwd());
}

// Every run folder under the home: <home>/<repo>/<run>/run.json.
export function allRuns() {
  const found = [];
  const base = home();
  if (!fs.existsSync(base)) return found;
  const repos = fs.readdirSync(base);
  for (let i = 0; i < repos.length; i++) {
    const repoDir = path.join(base, repos[i]);
    if (!fs.statSync(repoDir).isDirectory()) continue;
    const runs = fs.readdirSync(repoDir);
    for (let k = 0; k < runs.length; k++) {
      const d = path.join(repoDir, runs[k]);
      if (fs.existsSync(path.join(d, 'run.json'))) found.push({ d, j: readRun(d) });
    }
  }
  return found;
}

export const openRunOf = (session) => allRuns().find((r) => !r.j.finished && r.j.session_id === session);

// A run folder path or a run id.
export function locate(id) {
  if (!id) usage('name the run: its id or its folder');
  if (fs.existsSync(path.join(id, 'run.json'))) {
    const d = path.resolve(id);
    return { d, j: readRun(d) };
  }
  const hits = allRuns().filter((r) => r.j.run === id);
  if (hits.length !== 1) throw new Fail(hits.length ? `run id ${id} is in several repos: pass its folder` : `no run ${id}`);
  return hits[0];
}

const SKIP = new Set(['.git', 'node_modules']);
function walk(abs, rel, acc) {
  if (fs.statSync(abs).isFile()) {
    acc.push(`F ${rel} ${sha(fs.readFileSync(abs))}`);
    return;
  }
  const names = fs.readdirSync(abs).sort();
  for (let i = 0; i < names.length; i++) {
    if (!SKIP.has(names[i])) walk(path.join(abs, names[i]), `${rel}/${names[i]}`, acc);
  }
}

// One hash over every artifact path, so any edit anywhere in the artifact changes it.
export function artifactHash(paths) {
  const acc = [];
  const list = [...paths].sort();
  for (let i = 0; i < list.length; i++) {
    if (fs.existsSync(list[i])) walk(list[i], list[i], acc);
    else acc.push(`MISSING ${list[i]}`);
  }
  return sha(acc.join('\n'));
}

const LOCK_RE = /^\S+ LOCK (\S+) sha256:([0-9a-f]{64}) bytes=(\d+)$/gm;
export function lastLock(d, rel) {
  const hits = [...readText(path.join(d, 'LOG.md')).matchAll(LOCK_RE)].filter((m) => m[1] === rel);
  return hits.length ? { sha: hits[hits.length - 1][2], bytes: Number(hits[hits.length - 1][3]) } : null;
}

// Evidence files start with "KEY value" lines, then a line "---", then the raw output.
export function evidenceHeader(file) {
  const text = readText(file);
  const end = text.indexOf('\n---\n');
  const head = {};
  if (end < 0) return head;
  const lines = text.slice(0, end).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const sp = lines[i].indexOf(' ');
    if (sp > 0) head[lines[i].slice(0, sp)] = lines[i].slice(sp + 1);
  }
  return head;
}

// Rows of every markdown table whose first cell is an id like R3 or D12.
export function tableRows(text) {
  const rows = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('|')) continue;
    const cells = line
      .slice(1, line.endsWith('|') ? -1 : undefined)
      .split('|')
      .map((c) => c.trim());
    if (/^[RD]\d+$/.test(cells[0])) rows.push(cells);
  }
  return rows;
}

// Requirement ids in SPEC.md: lines that start with "- R<n>".
export const specReqs = (text) => [...text.matchAll(/^- (R\d+)\b/gm)].map((m) => m[1]);
// Requirements retired by the owner in an amendment: "R<n> WAIVED owner: "...""
export const waivedReqs = (text) => [...text.matchAll(/^- (R\d+) WAIVED owner: ".+"/gm)].map((m) => m[1]);

export const NEED = { Small: 2, Medium: 3, Large: 4 }; // fresh checkers per round
export const SIZES = Object.keys(NEED);
export const MODES = ['do', 'check'];
export const STATES = ['working', 'waiting-owner', 'stopped'];
