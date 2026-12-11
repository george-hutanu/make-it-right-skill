# Fix and improve

Read this at steps 4 and 5.

## The fix loop

For each OPEN defect, worst first (WRONG and MISSING, then EXTRA, then UNCLEAR, then WEAK):
1. Red: its D-check fails on the current version (`run.mjs check <run> D<n> -- <command>`). If you cannot make a check fail, you have not understood the defect: triage it again.
2. Fix: the smallest change that makes that check pass, inside the scope. One defect per change.
3. Green: run the same D-check again. It passes.
4. Regression: run every R check and every FIXED D-check again on the new version, then update LEDGER.md and DEFECTS.md with the new evidence paths.
5. A fix that turns any other check red is reverted (copy back from `before/` or undo your edit) and replaced by another fix. Never trade one defect for another.

After the last fix, all evidence must come from the final version: verify.mjs rejects anything older.

## Never

- Edit a test, a fixture or a check so that it passes, unless the test is itself the defect and a requirement with a source says so.
- Suppress a warning, skip a test, widen a tolerance or catch and ignore an error to turn a check green.
- Change a source, or SPEC.md above its lock.
- Touch files outside the artifact paths. If a fix truly needs another file, add it with `run.mjs set <run> artifacts <full comma list>`, which clears the verdict, and say why in LOG.md.
- Fix something no requirement covers. It goes under "Also noticed", or becomes an amendment if a source supports it.

## Improve only if needed

"Improvement if needed" means the artifact is correct but works against its own stated purpose. All of these must hold:
1. A checker or a check reported it as WEAK, with evidence.
2. It hurts the purpose sentence in SPEC.md, not a preference: a script that is correct but takes 40 minutes where the purpose says "run on every commit"; a document that is accurate but buries the one command the reader came for; a query that is right today but breaks on the next month's data.
3. A requirement can state it and a check can test it.
4. It stays inside the scope and changes no verified behaviour.

Then append it to SPEC.md as an amendment (reason: "accepted WEAK finding D<n>"), lock again, and fix it with the loop above. At most 3 per run. Everything else that could be better goes under "Could improve", 3 lines at most.

Bold, taste or design improvements belong to /make-it-better, not here.
