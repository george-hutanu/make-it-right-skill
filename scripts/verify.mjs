#!/usr/bin/env node
// verify.mjs: the only judge of a make-it-right run. No dependencies.
// usage: node verify.mjs <run folder | run id> [--no-set] | --self-test
// Reads run.json, LOG.md, SPEC.md, LEDGER.md, DEFECTS.md, evidence/, critic/, rounds/.
// Prints one "ERROR: <reason>" line per broken proof, a COUNTS line, then "VERDICT <verdict>":
//   100% VERIFIED      every requirement verified on the final artifact, no open defect, last round of fresh checkers clean
//   VERIFIED EXCEPT <n> as above, but n requirements or findings are owner checks, waived or disputed
//   SELF-CHECKED        no independent checkers ran (DEGRADED no-helpers in LOG.md); never 100%
//   NOT CORRECT         a requirement failed or a defect is still open
//   BLOCKED             a requirement waits for an owner answer
//   UNPROVEN            the proof is broken (any ERROR): fix the proof, never the evidence files
// Unless --no-set, writes verdict, counts and the verified artifact hash into run.json.
// Exit: 0 for 100% VERIFIED or VERIFIED EXCEPT, 1 otherwise, 64 usage.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  Fail, out, sha, readText, readRun, saveRun, log, locate, artifactHash, lastLock, evidenceHeader, tableRows,
  specReqs, waivedReqs, NEED,
} from './lib.mjs';

const SELF = fileURLToPath(import.meta.url);
const LEDGER_STATUS = ['VERIFIED', 'FAILED', 'UNVERIFIABLE', 'WAIVED', 'BLOCKED'];
const DEFECT_STATUS = ['OPEN', 'FIXED', 'REJECTED', 'DISPUTED', 'OUT-OF-SCOPE'];

// A finding line in a checker reply: "FINDING F3 | R2 | where | KIND | what | evidence".
const findingIds = (text) => [...text.matchAll(/^FINDING (F\d+)\b/gm)].map((m) => m[1]);

export function verify(d) {
  const errors = [];
  const err = (m) => errors.push(m);
  const j = readRun(d);
  const art = artifactHash(j.artifacts);
  const logText = readText(path.join(d, 'LOG.md'));

  // 1. The spec: locked, unchanged since the last lock, critiqued.
  const specText = readText(path.join(d, 'SPEC.md'));
  const lockRec = lastLock(d, 'SPEC.md');
  if (!lockRec) err('SPEC.md was never locked');
  else if (sha(Buffer.from(specText)) !== lockRec.sha) err('SPEC.md changed after its last lock: append an amendment and lock again');
  const declared = specReqs(specText);
  const waived = new Set(waivedReqs(specText));
  const reqs = [...new Set(declared)];
  const definedTwice = reqs.filter((r) => declared.filter((x) => x === r).length - (waived.has(r) ? 1 : 0) > 1);
  if (definedTwice.length) err(`requirements defined twice in SPEC.md: ${definedTwice.join(', ')}`);
  if (!reqs.length) err('SPEC.md has no requirements');
  const criticDir = path.join(d, 'critic');
  if (!fs.existsSync(criticDir) || !fs.readdirSync(criticDir).some((f) => readText(path.join(criticDir, f)).trim())) {
    err('no critic reply in critic/');
  }

  // Evidence must exist, belong to the id, and be bound to the final artifact; a command must have exited 0.
  const evidenceOk = (id, cell, where) => {
    const files = (cell || '').split(',').map((s) => s.trim()).filter((s) => s && s !== '-');
    if (!files.length) return err(`${where}: no evidence file`);
    for (let i = 0; i < files.length; i++) {
      const abs = path.resolve(d, files[i]);
      if (!abs.startsWith(path.join(d, 'evidence') + path.sep) || !fs.existsSync(abs)) {
        err(`${where}: ${files[i]} is not a file in evidence/`);
        continue;
      }
      const h = evidenceHeader(abs);
      if (!(h.REQ || '').split(',').includes(id)) err(`${where}: ${files[i]} was recorded for ${h.REQ || 'nothing'}, not ${id}`);
      if (h.ARTIFACT !== art) err(`${where}: ${files[i]} ran on an older version of the artifact`);
      if (h.KIND === 'command' && h.EXIT !== '0') err(`${where}: ${files[i]} exited ${h.EXIT}`);
      if (!['command', 'record'].includes(h.KIND)) err(`${where}: ${files[i]} was not written by run.mjs`);
    }
  };

  // 2. The ledger: one row per requirement.
  const rows = tableRows(readText(path.join(d, 'LEDGER.md'))).filter((c) => c[0].startsWith('R'));
  const count = { reqs: reqs.length, verified: 0, failed: 0, unverifiable: 0, waived: 0, blocked: 0 };
  for (let i = 0; i < reqs.length; i++) {
    const mine = rows.filter((c) => c[0] === reqs[i]);
    if (mine.length !== 1) {
      err(`LEDGER.md has ${mine.length} rows for ${reqs[i]}, needs 1`);
      continue;
    }
    const [id, st, ev, note = ''] = mine[0];
    if (!LEDGER_STATUS.includes(st)) err(`${id}: unknown status ${st}`);
    if (st === 'VERIFIED') evidenceOk(id, ev, id);
    if (st === 'UNVERIFIABLE' && !/owner check:/i.test(note)) err(`${id}: UNVERIFIABLE needs "owner check: <what the owner checks>"`);
    if (st === 'WAIVED' && !waived.has(id)) err(`${id}: WAIVED needs a "- ${id} WAIVED owner: \\"<quote>\\"" amendment in SPEC.md`);
    if (st === 'BLOCKED' && !/question:/i.test(note)) err(`${id}: BLOCKED needs "question: <the owner question>"`);
    if (LEDGER_STATUS.includes(st)) count[st.toLowerCase()]++;
  }
  const unknown = rows.filter((c) => !reqs.includes(c[0]));
  if (unknown.length) err(`LEDGER.md rows for requirements not in SPEC.md: ${unknown.map((c) => c[0]).join(', ')}`);

  // 3. Rounds and the defects they produced.
  const defects = tableRows(readText(path.join(d, 'DEFECTS.md'))).filter((c) => c[0].startsWith('D'));
  const dc = { defects: defects.length, open: 0, fixed: 0, rejected: 0, disputed: 0, outOfScope: 0 };
  const triaged = new Set();
  for (let i = 0; i < defects.length; i++) {
    const [id, from, , , , st, ev] = defects[i];
    if (!DEFECT_STATUS.includes(st)) err(`${id}: unknown status ${st}`);
    if (st === 'FIXED') evidenceOk(id, ev, id); // the fix's check, rerun on the final version
    if (st === 'REJECTED') {
      const files = (ev || '').split(',').map((s) => s.trim()).filter((s) => s && s !== '-');
      const missing = files.filter((f) => !fs.existsSync(path.resolve(d, f)));
      if (!files.length || missing.length) err(`${id}: REJECTED needs counter-evidence files that exist${missing.length ? ` (missing ${missing.join(', ')})` : ''}`);
    }
    const refs = (from || '').split(',').map((s) => s.trim());
    for (let k = 0; k < refs.length; k++) triaged.add(refs[k]);
    const key = { OPEN: 'open', FIXED: 'fixed', REJECTED: 'rejected', DISPUTED: 'disputed', 'OUT-OF-SCOPE': 'outOfScope' }[st];
    if (key) dc[key]++;
  }

  const degraded = /^\S+ DEGRADED no-helpers\b/m.test(logText);
  const roundsDir = path.join(d, 'rounds');
  let lastClean = false;
  let checkersLast = 0;
  for (let n = 1; n <= j.rounds; n++) {
    const dir = path.join(roundsDir, String(n));
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^checker-\d+\.txt$/.test(f)) : [];
    for (let k = 0; k < files.length; k++) {
      const text = readText(path.join(dir, files[k]));
      const name = files[k].replace(/\.txt$/, '');
      if (!/^CHECKED\b/m.test(text)) err(`round ${n} ${files[k]}: no CHECKED line, the reply is incomplete`);
      const found = findingIds(text);
      if (!found.length && !/^NONE\s*$/m.test(text)) err(`round ${n} ${files[k]}: neither FINDING lines nor NONE`);
      for (let f = 0; f < found.length; f++) {
        if (!triaged.has(`r${n}/${name}:${found[f]}`)) err(`round ${n} ${name} ${found[f]} has no DEFECTS.md row (from r${n}/${name}:${found[f]})`);
      }
    }
    if (n === j.rounds) {
      checkersLast = files.length;
      const onFinal = readText(path.join(dir, 'ARTIFACT')).trim() === art;
      const confirmed = defects.filter((c) => (c[1] || '').split(',').some((s) => s.trim().startsWith(`r${n}/`)) && ['OPEN', 'FIXED'].includes(c[5]));
      if (!onFinal) err(`the last round (${n}) ran on an older version: open a new round on the final version`);
      if (files.length < NEED[j.size]) err(`round ${n} has ${files.length} checker replies, a ${j.size} run needs ${NEED[j.size]}`);
      lastClean = onFinal && files.length >= NEED[j.size] && confirmed.length === 0;
      if (onFinal && confirmed.length) err(`round ${n} confirmed ${confirmed.length} defects on the final version: fix them and run a new round`);
    }
  }
  if (j.rounds === 0 && !degraded) err('no round of fresh checkers ran (log "DEGRADED no-helpers" only when no helper can start)');

  const counts = { ...count, ...dc, rounds: j.rounds, checkers_last: checkersLast };
  const except = count.unverifiable + count.waived + dc.disputed;
  let verdict;
  if (count.failed || dc.open) verdict = 'NOT CORRECT';
  else if (count.blocked) verdict = 'BLOCKED';
  else if (errors.length) verdict = 'UNPROVEN';
  else if (j.rounds === 0) verdict = 'SELF-CHECKED';
  else if (!lastClean) verdict = 'UNPROVEN';
  else verdict = except ? `VERIFIED EXCEPT ${except}` : '100% VERIFIED';
  return { verdict, errors, counts, art };
}

function selfTest() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mir-test-'));
  const env = { ...process.env, MIR_HOME: path.join(tmp, 'home') };
  const proj = path.join(tmp, 'proj');
  fs.mkdirSync(proj);
  const RUN = path.join(path.dirname(SELF), 'run.mjs');
  const sh = (args, input) => spawnSync(process.execPath, [RUN, ...args], { cwd: proj, env, encoding: 'utf8', input });
  const vf = (d) => spawnSync(process.execPath, [SELF, d], { env, encoding: 'utf8' }).stdout;
  let fails = 0;
  const t = (name, ok, detail = '') => {
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` :: ${detail}`}`);
  };
  try {
    const art = path.join(proj, 'sum.txt');
    fs.writeFileSync(art, '2 + 2 = 4\n');
    const init = sh(['init', '--target', 'sum', '--session', 's1', '--artifact', 'sum.txt', '--repo', 'demo']).stdout.trim();
    const d = init.split(' ')[2];
    t('init prints the run folder', /^INIT \d{4}-\d\d-\d\d-sum \//.test(init), init);
    t('one open run per session', sh(['init', '--target', 'x', '--session', 's1', '--repo', 'demo']).status === 1);
    const w = (f, s) => fs.writeFileSync(path.join(d, f), s);
    t('check before the lock is refused', sh(['check', d, 'R1', '--', 'true']).status === 1);
    w('SPEC.md', '# Spec\n- R1 [explicit]: the sum is 4.\n- R2 [format]: one line.\n');
    t('lock', sh(['lock', d, 'SPEC.md']).status === 0);
    t('round before the critic is refused', sh(['round', d]).status === 1);
    w('critic/raw-1.txt', 'MISSING none\n');
    const c1 = sh(['check', d, 'R1', '--', 'grep -q "= 4" sum.txt']);
    const c2 = sh(['check', d, 'R2', '--', 'test "$(wc -l < sum.txt)" -eq 1']);
    t('checks pass', c1.status === 0 && c2.status === 0, c1.stdout + c2.stdout);
    t('a failing check exits 1', sh(['check', d, 'R1', '--', 'false']).status === 1);
    t('a check that edits the artifact is refused', sh(['check', d, 'R1', '--', 'echo x >> sum.txt']).status === 1);
    fs.writeFileSync(art, '2 + 2 = 4\n');
    sh(['round', d]);
    w('rounds/1/checker-1.txt', 'CHECKER requirements\nNONE\nCHECKED R1 R2\n');
    w('rounds/1/checker-2.txt', 'CHECKER edges\nNONE\nCHECKED R1 R2\n');
    w('LEDGER.md', '| req | status | evidence | note |\n|---|---|---|---|\n| R1 | VERIFIED | evidence/R1-1.txt | |\n| R2 | VERIFIED | evidence/R2-1.txt | |\n');
    w('DEFECTS.md', '| id | from | req | where | defect | status | evidence |\n|---|---|---|---|---|---|---|\n');
    t('clean run is 100% VERIFIED', /VERDICT 100% VERIFIED$/.test(vf(d).trim()), vf(d));

    w('LEDGER.md', '| R1 | VERIFIED | evidence/R1-2.txt | |\n| R2 | VERIFIED | evidence/R2-1.txt | |\n');
    t('failed-command evidence cannot verify', /exited 1[\s\S]*VERDICT UNPROVEN/.test(vf(d)), vf(d));
    w('LEDGER.md', '| R1 | VERIFIED | evidence/R2-1.txt | |\n| R2 | VERIFIED | evidence/R2-1.txt | |\n');
    t('evidence for another id cannot verify', /recorded for R2, not R1/.test(vf(d)), vf(d));
    w('LEDGER.md', '| R1 | VERIFIED | evidence/R1-1.txt | |\n');
    t('a requirement without a row', /0 rows for R2/.test(vf(d)), vf(d));
    w('LEDGER.md', '| R1 | VERIFIED | evidence/R1-1.txt | |\n| R2 | UNVERIFIABLE | - | owner check: read it |\n');
    t('owner check gives VERIFIED EXCEPT 1', /VERDICT VERIFIED EXCEPT 1$/.test(vf(d).trim()), vf(d));
    w('LEDGER.md', '| R1 | VERIFIED | evidence/R1-1.txt | |\n| R2 | FAILED | - | |\n');
    t('a failed requirement is NOT CORRECT', /VERDICT NOT CORRECT$/.test(vf(d).trim()), vf(d));
    w('LEDGER.md', '| R1 | VERIFIED | evidence/R1-1.txt | |\n| R2 | VERIFIED | evidence/R2-1.txt | |\n');

    w('rounds/1/checker-2.txt', 'CHECKER edges\nFINDING F1 | R2 | sum.txt:1 | WRONG | trailing space | cat -A\nCHECKED R1 R2\n');
    t('an untriaged finding breaks the proof', /F1 has no DEFECTS.md row/.test(vf(d)), vf(d));
    w('DEFECTS.md', '| D1 | r1/checker-2:F1 | R2 | sum.txt:1 | trailing space | OPEN | - |\n');
    t('an open defect is NOT CORRECT', /VERDICT NOT CORRECT$/.test(vf(d).trim()), vf(d));
    sh(['check', d, 'D1', '--', 'true']);
    w('DEFECTS.md', '| D1 | r1/checker-2:F1 | R2 | sum.txt:1 | trailing space | REJECTED | evidence/D1-1.txt |\n');
    t('a rejected finding with counter-evidence is clean', /VERDICT 100% VERIFIED$/.test(vf(d).trim()), vf(d));

    fs.writeFileSync(art, '2 + 2 = 4 \n');
    t('an edit makes evidence stale', /older version of the artifact[\s\S]*last round \(1\) ran on an older version[\s\S]*VERDICT UNPROVEN/.test(vf(d)), vf(d));
    fs.writeFileSync(art, '2 + 2 = 4\n');

    fs.appendFileSync(path.join(d, 'SPEC.md'), '\n## Amendment 1\n- R3 [implicit]: ends with a newline.\n');
    t('an unlocked amendment breaks the proof', /changed after its last lock/.test(vf(d)), vf(d));
    t('appending then locking is allowed', sh(['lock', d, 'SPEC.md']).status === 0);
    w('SPEC.md', '# Spec\n- R1 [explicit]: the sum is five.\n');
    t('editing above the lock is refused', sh(['lock', d, 'SPEC.md']).status === 1);

    const g = (cmd, session = 's1') => sh(['guard'], JSON.stringify({ session_id: session, tool_input: { command: cmd } })).status;
    t('guard blocks a push', g('git push origin x') === 2);
    t('guard blocks a commit', g('cd a && git commit -m x') === 2);
    t('guard allows a read', g('git status') === 0);
    t('guard ignores other sessions', g('git push', 's2') === 0);
    const stop = (extra) => sh(['stop-hook'], JSON.stringify({ session_id: 's1', ...extra })).status;
    t('stop hook blocks while working', stop({}) === 2);
    t('stop hook lets a second stop through', stop({ stop_hook_active: true }) === 0);
    sh(['set', d, 'state', 'waiting-owner']);
    t('stop hook allows waiting-owner', stop({}) === 0);
    fs.writeFileSync(art, 'changed\n');
    t('finish refuses a version verify did not see', sh(['finish', d]).status === 1);
    sh(['set', d, 'state', 'stopped']);
    t('finish a stopped run', sh(['finish', d]).status === 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(fails ? `SELF-TEST FAILED ${fails}` : 'SELF-TEST OK');
  return fails ? 1 : 0;
}

function main(argv) {
  if (argv[0] === '--self-test') return selfTest();
  if (!argv[0] || argv[0] === '--help') {
    out(readText(SELF).split('\n').slice(1, 14).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
    return argv[0] ? 0 : 64;
  }
  const r = locate(argv[0]);
  const { verdict, errors, counts, art } = verify(r.d);
  for (let i = 0; i < errors.length; i++) out(`ERROR: ${errors[i]}`);
  out(`COUNTS ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(' ')}`);
  out(`VERDICT ${verdict}`);
  if (!argv.includes('--no-set') && !r.j.finished) {
    Object.assign(r.j, { verdict, counts, verified_artifact: art });
    saveRun(r.d, r.j);
    log(r.d, `VERIFY ${verdict} errors=${errors.length}`);
  }
  return verdict === '100% VERIFIED' || verdict.startsWith('VERIFIED EXCEPT') ? 0 : 1;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  out(`ERROR: ${e instanceof Fail ? e.message : `internal: ${e.message}`}`);
  process.exitCode = e instanceof Fail ? e.code : 1;
}
