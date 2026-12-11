# Verdicts

Read this at step 7. verify.mjs sets the verdict; this file says what each one means and how to report it.

| Verdict | When | What you may say |
|---|---|---|
| `100% VERIFIED` | Every requirement VERIFIED by evidence from the final version, no OPEN or DISPUTED defect, the last round of fresh checkers ran on the final version and confirmed nothing, the spec was critiqued and locked. | "100% verified against the <n> locked requirements." |
| `VERIFIED EXCEPT <n>` | As above, except n requirements are owner checks, waived by the owner, or disputed findings. | "Verified except <n>: <list>." Never round it up to 100%. |
| `SELF-CHECKED` | No fresh checker could run (DEGRADED in LOG.md). | "Self-checked, not independent." |
| `NOT CORRECT` | A requirement FAILED or a defect is OPEN, typically at the round cap. | What is still wrong, with its evidence. |
| `BLOCKED` | A requirement waits for an owner answer. | The question, and what is verified meanwhile. |
| `UNPROVEN` | verify.mjs printed an ERROR: missing, stale or mismatched evidence, an untriaged finding, an unlocked spec edit, too few checkers, or no clean round on the final version. | Do the missing work and verify again. Report UNPROVEN only at the round cap or on the stop word. |

## What 100% claims, and what it does not

- It claims: every locked requirement holds on this exact version, each shown by a recorded check, and independent checkers looking for errors found none they could confirm.
- It does not claim: that the spec is complete beyond what the sources, the critic and the checkers found; that the artifact will stay correct after anyone edits it; anything about systems, data or people the checks did not reach.
- Say "100% verified against the locked spec", never "guaranteed" or "bug-free".

## Honesty

- Every number in the final message comes from verify.mjs's COUNTS line or the run's files.
- A finding you rejected is reported in the counts, not hidden.
- Never edit evidence, a checker reply, LOG.md or a lock line. Never write evidence by hand. Never open a round only to get an artifact hash on record without starting its checkers.
- If you notice after finishing that something was wrong, say so in the conversation and start a new run on it. A finished run is not edited.

## Final message

At most 5 one-line bullets, as in SKILL.md, each from the run's files. Add the run folder path to the first bullet when the artifact lives in the run folder (mode `do` with output there).
