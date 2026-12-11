# make-it-right: one task, 100% right, with the proof

A Claude Code skill, sibling of [make-it-better](https://github.com/george-hutanu/make-it-better-skill). make-it-better finds one bold improvement and proves it wins. make-it-right takes one specific task (code, a script, a query, a migration, a config, a data transform, a calculation, a document or an answer), corrects it, improves it only where its own purpose needs it, and proves every requirement holds on the final version. When it cannot prove 100%, it says exactly what is missing.

## Install

User level (works in every project):

```bash
git clone <this repository> ~/.claude/skills/make-it-right
```

Project level: clone into `<project>/.claude/skills/make-it-right` and change the two hook commands in the frontmatter of `SKILL.md` to `node "${CLAUDE_PROJECT_DIR}/.claude/skills/make-it-right/scripts/run.mjs" ...`.

Start a new Claude Code session after installing. Requires node 20 or later; no packages.

## Use

| Type | What happens |
|---|---|
| `/make-it-right check the invoice totals query` | Mode check: verifies an existing artifact and corrects what is wrong |
| `/make-it-right write the migration that splits users.name` | Mode do: carries out the task, then proves it |
| `/make-it-right the setup guide size=Medium` | Sets the size: more checkers per round |
| `/make-it-right` | Uses the last thing the conversation produced |
| `/make-it-right resume` / `status` | Continues or lists this session's open run |

## How it works

1. Define correct: every source read, every requirement written as one checkable line with its source, the implicit ones from a checklist per kind of task, a fresh critic hunting for gaps. Then the spec is locked by hash: it can only grow by logged amendments, never be weakened.
2. Every requirement is checked by a command (`run.mjs check`) or a recorded comparison. Each evidence file carries the artifact's hash, so any later edit makes it stale.
3. Fresh blind checkers, each on a different lens, assume an error exists and hunt for it. Every finding is reproduced or refuted with evidence; none is fixed or dismissed on anyone's word.
4. Each confirmed defect is fixed red-first with the smallest change, then every check runs again.
5. Rounds repeat until a round on the final version confirms nothing (at most 5).
6. `scripts/verify.mjs` alone sets the verdict: `100% VERIFIED`, `VERIFIED EXCEPT <n>`, `SELF-CHECKED`, `NOT CORRECT`, `BLOCKED` or `UNPROVEN`.

Two hooks keep it honest while a run is open: a Bash guard blocks commit, push, pull requests, publishing and discarding work, and a Stop hook refuses to end the turn until the run is verified and finished, or explicitly waiting for the owner.

Runs live in `~/make-it-right/<repo>/<date>-<target>/` (set `MIR_HOME` to move them), with one `RUNS.md` per repository.

## Layout

| Path | What it is |
|---|---|
| `SKILL.md` | The controller the agent reads first |
| `references/spec.md` | Sources, atomic requirements, check methods, implicit requirements by kind of task, the lock |
| `references/checkers.md` | Helper contract, lenses, prompts, finding format, triage, degraded mode |
| `references/fix.md` | The red-first fix loop and the improve-only-if-needed rule |
| `references/verdict.md` | What each verdict means and what 100% does not claim |
| `templates/` | SPEC.md, LEDGER.md, DEFECTS.md |
| `scripts/` | Run state and hooks (`run.mjs`), the judge (`verify.mjs`), shared helpers, the self-test |

## Check the skill itself

```bash
sh scripts/self-test.sh
```

Ends with `SELFTEST OK`. It touches nothing outside a temp folder.

## Known limits

- The scripts cannot tell whether a checker reply came from a real fresh agent, or whether a check tests what its requirement says. Those stay the agent's duty.
- 100% is relative to the locked spec. A requirement nobody wrote down is not checked.
- The guard reads Bash commands only; it does not see file edits.
- The hooks and the flow are tested by the self-test, not yet inside a live session.
