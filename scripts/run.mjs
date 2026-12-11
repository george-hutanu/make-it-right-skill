#!/usr/bin/env node
// run.mjs: run state for make-it-right. No dependencies.
//   init --target <slug> --session <id> [--mode do|check] [--size Small|Medium|Large] [--artifact <path>]... [--repo <name>]
//   status --session <id> [--repo <name>]      open runs in this repo and the next step of each
//   set <run> <field> <value>                  state (working|waiting-owner|stopped), size, mode, session_id, artifacts (comma list)
//   lock <run> SPEC.md                         record the file's hash; a later lock allows appending only
//   artifact <run>                             print the current artifact hash
//   check <run> <R1[,R2]|D1> -- <command>      run a check from the run's repo root, save evidence bound to the artifact hash
//   record <run> <R1[,R2]|D1> <file>           save evidence that is not a command (a comparison, a checker's reply)
//   round <run>                                open the next round of fresh checkers on the current artifact
//   finish <run>                               close the run (needs verify.mjs on the final version, or state stopped)
//   guard | stop-hook                          hook entry points: read the hook JSON on stdin
// Runs live in ${MIR_HOME:-~/make-it-right}/<repo>/<date>-<slug>/. Exit: 0 ok, 1 refused or check failed, 2 hook block, 64 usage.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  Fail, usage, out, home, sha, now, readText, readRun, saveRun, log, repoName, allRuns, openRunOf, locate,
  artifactHash, lastLock, specReqs, SIZES, MODES, STATES,
} from './lib.mjs';

const SELF = fileURLToPath(import.meta.url);
const TEMPLATES = path.join(path.dirname(SELF), '..', 'templates');
const MAX_ROUNDS = () => Number(process.env.MIR_MAX_ROUNDS || 5);

function parse(args) {
  const pos = [];
  const fl = { artifact: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      fl.cmd = args.slice(i + 1).join(' ');
      break;
    }
    if (!a.startsWith('--')) {
      pos.push(a);
      continue;
    }
    const key = a.slice(2);
    const val = args[i + 1];
    if (val === undefined || val.startsWith('--')) usage(`--${key} needs a value`);
    if (key === 'artifact') fl.artifact.push(val);
    else fl[key] = val;
    i++;
  }
  return { pos, fl };
}

const writable = (r) => {
  if (r.j.finished) throw new Fail(`run ${r.j.run} is finished`);
  return r;
};
const requireLock = (r) => {
  if (!lastLock(r.d, 'SPEC.md')) throw new Fail('lock SPEC.md first: correct is defined before anything is checked');
};

function init(fl) {
  if (!fl.target || !/^[a-z0-9][a-z0-9-]*$/.test(fl.target)) usage('init needs --target <slug> (a-z, 0-9 and -)');
  if (!fl.session) usage('init needs --session <id>');
  const mode = fl.mode || 'check';
  const size = fl.size || 'Small';
  if (!MODES.includes(mode)) usage(`--mode is one of ${MODES.join(', ')}`);
  if (!SIZES.includes(size)) usage(`--size is one of ${SIZES.join(', ')}`);
  const mine = openRunOf(fl.session);
  if (mine) throw new Fail(`this session already owns open run ${mine.j.run}: resume or finish it`);
  const repo = repoName(fl);
  const base = path.join(home(), repo);
  const day = now().slice(0, 10);
  let id = `${day}-${fl.target}`;
  for (let n = 2; fs.existsSync(path.join(base, id)); n++) id = `${day}-${fl.target}-${n}`;
  const d = path.join(base, id);
  const dirs = ['evidence', 'rounds', 'critic', 'before'];
  for (let i = 0; i < dirs.length; i++) fs.mkdirSync(path.join(d, dirs[i]), { recursive: true });
  const artifacts = fl.artifact.map((p) => path.resolve(p));
  for (let i = 0; i < artifacts.length; i++) {
    if (!fs.existsSync(artifacts[i])) continue; // mode do: the artifact may not exist yet
    const dest = path.join(d, 'before', `${i + 1}-${path.basename(artifacts[i])}`);
    fs.cpSync(artifacts[i], dest, { recursive: true, filter: (src) => !/(^|\/)(\.git|node_modules)(\/|$)/.test(src) });
  }
  const tpl = ['SPEC.md', 'LEDGER.md', 'DEFECTS.md'];
  for (let i = 0; i < tpl.length; i++) {
    const src = path.join(TEMPLATES, tpl[i]);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(d, tpl[i]));
  }
  const j = {
    run: id, target: fl.target, repo, cwd: process.cwd(), session_id: fl.session, mode, size, artifacts,
    state: 'working', rounds: 0, verdict: null, verified_artifact: null, counts: null, started: now(), finished: false,
  };
  saveRun(d, j);
  log(d, `INIT ${id} mode=${mode} size=${size} artifacts=${artifacts.join(',') || '-'}`);
  out(`INIT ${id} ${d}`);
}

function nextStep(d, j) {
  if (!lastLock(d, 'SPEC.md')) return '1-define';
  if (j.rounds === 0) return '2-make-or-baseline';
  if (!j.verdict) return '3-hunt / 4-fix / 6-recheck';
  return j.verified_artifact === artifactHash(j.artifacts) ? '7-close' : '6-recheck (changed since verify)';
}

function status(fl) {
  const repo = repoName(fl);
  const runs = allRuns().filter((r) => !r.j.finished && r.j.repo === repo);
  out(`STATUS repo=${repo} home=${home()} open=${runs.length}`);
  for (let i = 0; i < runs.length; i++) {
    const { d, j } = runs[i];
    const who = j.session_id === fl.session ? 'this' : 'other';
    out(`RUN ${j.run} owner=${who} state=${j.state} mode=${j.mode} size=${j.size} rounds=${j.rounds} verdict=${j.verdict || '-'} step=${nextStep(d, j)} folder=${d}`);
  }
}

function set(pos) {
  const [id, key, ...rest] = pos;
  const value = rest.join(' ');
  if (!key || !value) usage('set <run> <field> <value>');
  const r = writable(locate(id));
  if (key === 'state' && !STATES.includes(value)) usage(`state is one of ${STATES.join(', ')}`);
  else if (key === 'size' && !SIZES.includes(value)) usage(`size is one of ${SIZES.join(', ')}`);
  else if (key === 'mode' && !MODES.includes(value)) usage(`mode is one of ${MODES.join(', ')}`);
  else if (key === 'session_id') {
    const owner = openRunOf(value);
    if (owner && owner.j.run !== r.j.run) throw new Fail(`session ${value} already owns open run ${owner.j.run}`);
  } else if (!['state', 'size', 'mode', 'artifacts'].includes(key)) usage(`${key} cannot be set by hand`);
  if (key === 'artifacts') {
    r.j.artifacts = value.split(',').map((p) => path.resolve(r.j.cwd, p.trim()));
    r.j.verdict = null; // the evidence was bound to the old artifact set
  } else r.j[key] = value;
  saveRun(r.d, r.j);
  log(r.d, `SET ${key}=${value}`);
  out(`SET ${r.j.run} ${key}=${value}`);
}

function lock(pos) {
  const [id, file] = pos;
  if (file !== 'SPEC.md') usage('lock <run> SPEC.md');
  const r = writable(locate(id));
  const abs = path.join(r.d, file);
  if (!fs.existsSync(abs)) throw new Fail(`no ${file} in ${r.d}`);
  const buf = fs.readFileSync(abs);
  if (specReqs(buf.toString('utf8')).length === 0) throw new Fail('SPEC.md has no requirement lines ("- R1 ...")');
  const prev = lastLock(r.d, file);
  if (prev && (buf.length < prev.bytes || sha(buf.subarray(0, prev.bytes)) !== prev.sha)) {
    throw new Fail(`${file} was edited above its last lock: after a lock only appending an amendment is allowed`);
  }
  const h = sha(buf);
  log(r.d, `LOCK ${file} sha256:${h} bytes=${buf.length}`);
  out(`LOCK ${file} sha256:${h} bytes=${buf.length}`);
}

function ids(spec) {
  const list = (spec || '').split(',');
  for (let i = 0; i < list.length; i++) if (!/^[RD]\d+$/.test(list[i])) usage(`not a requirement or defect id: ${list[i]}`);
  return list;
}

function writeEvidence(r, list, head, body) {
  const dir = path.join(r.d, 'evidence');
  let n = 1;
  for (; fs.existsSync(path.join(dir, `${list[0]}-${n}.txt`)); n++);
  const rel = `evidence/${list[0]}-${n}.txt`;
  const lines = [`REQ ${list.join(',')}`, ...Object.entries(head).map(([k, v]) => `${k} ${v}`), `TIME ${now()}`, '---', body];
  fs.writeFileSync(path.join(r.d, rel), lines.join('\n'));
  return rel;
}

function check(pos, fl) {
  const [id, spec] = pos;
  if (!spec || !fl.cmd) usage('check <run> <R1[,R2]|D1> -- <command>');
  const r = writable(locate(id));
  const list = ids(spec);
  requireLock(r);
  const art = artifactHash(r.j.artifacts);
  const p = spawnSync('sh', ['-c', fl.cmd], { cwd: r.j.cwd, encoding: 'utf8', timeout: 600000, maxBuffer: 64 * 1024 * 1024 });
  const exit = typeof p.status === 'number' ? p.status : 124;
  if (artifactHash(r.j.artifacts) !== art) {
    throw new Fail('the check changed the artifact, so its output is not evidence: use a check that only reads');
  }
  const body = `${(p.stdout || '').slice(-200000)}${p.stderr ? `\n[stderr]\n${p.stderr.slice(-50000)}` : ''}${p.error ? `\n[error] ${p.error.message}` : ''}`;
  const rel = writeEvidence(r, list, { KIND: 'command', ARTIFACT: art, CMD: fl.cmd.replace(/\n/g, ' '), EXIT: exit }, body);
  log(r.d, `CHECK ${list.join(',')} exit=${exit} ${rel}`);
  out(`CHECK ${list.join(',')} ${exit === 0 ? 'PASS' : 'FAIL'} exit=${exit} ${rel}`);
  return exit === 0 ? 0 : 1;
}

function record(pos) {
  const [id, spec, file] = pos;
  if (!file) usage('record <run> <R1[,R2]|D1> <file>');
  const r = writable(locate(id));
  const list = ids(spec);
  requireLock(r);
  const text = readText(path.resolve(file));
  if (!text.trim()) throw new Fail(`${file} is missing or empty`);
  const rel = writeEvidence(r, list, { KIND: 'record', ARTIFACT: artifactHash(r.j.artifacts), SOURCE: path.resolve(file) }, text);
  log(r.d, `RECORD ${list.join(',')} ${rel}`);
  out(`RECORD ${list.join(',')} ${rel}`);
}

function round(pos) {
  const r = writable(locate(pos[0]));
  requireLock(r);
  if (!fs.readdirSync(path.join(r.d, 'critic')).some((f) => readText(path.join(r.d, 'critic', f)).trim())) {
    throw new Fail('no critic reply in critic/: the spec is critiqued before the first round');
  }
  if (r.j.rounds >= MAX_ROUNDS()) throw new Fail(`round cap ${MAX_ROUNDS()} reached: verify and report the verdict as it stands`);
  const n = r.j.rounds + 1;
  const dir = path.join(r.d, 'rounds', String(n));
  const h = artifactHash(r.j.artifacts);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'ARTIFACT'), `${h}\n`);
  Object.assign(r.j, { rounds: n, verdict: null });
  saveRun(r.d, r.j);
  log(r.d, `ROUND ${n} artifact=${h}`);
  out(`ROUND ${n} ${dir} artifact=${h}`);
}

function finish(pos) {
  const r = writable(locate(pos[0]));
  if (r.j.state !== 'stopped') {
    if (!r.j.verdict) throw new Fail(`run verify.mjs ${r.d} first`);
    if (r.j.verified_artifact !== artifactHash(r.j.artifacts)) throw new Fail('the artifact changed after verify.mjs: check again, then verify');
  }
  const verdict = r.j.verdict || 'STOPPED';
  Object.assign(r.j, { finished: true, state: r.j.state === 'stopped' ? 'stopped' : 'done', verdict, ended: now() });
  saveRun(r.d, r.j);
  const ledger = path.join(path.dirname(r.d), 'RUNS.md');
  if (!fs.existsSync(ledger)) fs.writeFileSync(ledger, '| date | target | mode | verdict | requirements | defects fixed | folder |\n|---|---|---|---|---|---|---|\n');
  const c = r.j.counts || {};
  fs.appendFileSync(ledger, `| ${r.j.run.slice(0, 10)} | ${r.j.target} | ${r.j.mode} | ${verdict} | ${c.verified ?? '-'}/${c.reqs ?? '-'} | ${c.fixed ?? '-'} | ${r.d} |\n`);
  log(r.d, `FINISH verdict=${verdict} state=${r.j.state}`);
  out(`FINISH ${r.j.run} verdict=${verdict} state=${r.j.state}`);
}

// PreToolUse(Bash): while this session owns an open run, block what only the owner does after the run.
const BLOCKED = [
  [/\bgit\s+push\b/, 'git push'],
  [/\bgit\s+commit\b/, 'git commit'],
  [/\bgit\s+(reset\s+--hard|clean\b|stash\b|checkout\s+--\s|restore\b)/, 'discarding work with git (revert from the run\'s before/ folder)'],
  [/\bgh\s+pr\s+(create|merge)\b/, 'opening or merging a pull request'],
  [/\b(npm|pnpm|yarn)\s+publish\b/, 'publishing a package'],
];
function hookInput() {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    return null;
  }
}
function guard() {
  const input = hookInput();
  const cmd = input?.tool_input?.command;
  if (!cmd || !input.session_id) return 0;
  const run = openRunOf(input.session_id);
  if (!run || run.j.state === 'stopped') return 0;
  for (let i = 0; i < BLOCKED.length; i++) {
    if (BLOCKED[i][0].test(cmd)) {
      console.error(`make-it-right: ${BLOCKED[i][1]} is blocked while run ${run.j.run} is open. The owner does this after the run.`);
      return 2;
    }
  }
  return 0;
}

// Stop: a turn may not end while the run is still working; the agent must verify and finish, or say it waits for the owner.
function stopHook() {
  const input = hookInput();
  if (!input?.session_id || input.stop_hook_active) return 0;
  const run = openRunOf(input.session_id);
  if (!run || run.j.state !== 'working') return 0;
  console.error(
    `make-it-right: run ${run.j.run} is still open (state working). Run verify.mjs ${run.d}, then run.mjs finish ${run.j.run}; ` +
      'or, if you are asking the owner something, run.mjs set <run> state waiting-owner; or state stopped on the stop word.',
  );
  return 2;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '--help') {
    out(readText(SELF).split('\n').slice(1, 14).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
    return cmd ? 0 : 64;
  }
  if (cmd === 'guard') return guard();
  if (cmd === 'stop-hook') return stopHook();
  const { pos, fl } = parse(rest);
  const cmds = {
    init: () => init(fl),
    status: () => status(fl),
    set: () => set(pos),
    lock: () => lock(pos),
    artifact: () => out(`ARTIFACT ${artifactHash(locate(pos[0]).j.artifacts)}`),
    check: () => check(pos, fl),
    record: () => record(pos),
    round: () => round(pos),
    finish: () => finish(pos),
  };
  if (!cmds[cmd]) usage(`unknown command ${cmd}`);
  return cmds[cmd]() || 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  out(`ERROR: ${e instanceof Fail ? e.message : `internal: ${e.message}`}`);
  if (e.code === 64) out('usage: node run.mjs --help');
  process.exitCode = e instanceof Fail ? e.code : 1;
}
