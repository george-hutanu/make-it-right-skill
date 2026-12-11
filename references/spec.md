# Define correct

Read this at step 1. A run can only be as right as its spec: 100% means 100% of the locked requirements, so a missing requirement is an error nobody will look for.

Contents
1. Sources
2. Atomic requirements
3. Check methods
4. Implicit requirements by kind of task
5. Ambiguity
6. Lock and amendments

## 1. Sources

Read every source in full before writing a requirement. Strongest first:
1. The owner's words in this conversation.
2. The ticket, spec or document the owner named.
3. The project's rules and contracts (CLAUDE.md, AGENTS.md, schemas, API contracts, type definitions).
4. Existing tests and the behaviour other code depends on.
5. Official documentation of the tools, formats and standards involved, at the version in use.
6. Comments and docs inside the artifact itself. Weakest: an artifact is never the source for its own correctness.

When two sources disagree, the stronger wins and the conflict becomes an open question if the weaker one could be the intended one. Never pick silently.
Record each source with its path or URL. A quote is 15 words at most.

## 2. Atomic requirements

One requirement states one thing that is true or false of the artifact, checked one way.
- Bad: "R4: handles errors well." Good: "R4: on a missing input file it exits 2 and prints `no such file: <path>` on stderr."
- Split every "and": "R5: sorts by date and removes duplicates" is two requirements.
- Name the exact value: a number with its unit and rounding, a string with its case and spacing, a date with its zone.
- Kinds: `explicit` (a source says it), `implicit` (the kind of task demands it, section 4), `invariant` (always true, such as totals reconcile), `must-not-break` (what already works and must keep working), `format` (shape, encoding, layout).
- Each requirement names its source. An implicit requirement cites the section-4 line it comes from, or the standard behind it.
- Do not add a requirement no source supports. Preferences are not requirements. Reason: a spec padded with taste turns "correct" into "how I would have done it".

## 3. Check methods

Prefer the strongest method that fits:
1. `command`: a test, a script, a recomputation, a diff, a schema validation, a grep. Run with `run.mjs check`. Exit 0 means the requirement holds.
2. `compare`: a side-by-side of the artifact against the source, written as a short file (source quote, artifact quote, same or different) and saved with `run.mjs record`.
3. `checker`: a fresh helper judges this one requirement and nothing else (`checkers.md`, "Single-requirement checker"). Its reply is saved with `run.mjs record`.

Rules:
- A check must be able to fail. Run it once against a deliberately broken copy in the scratchpad when it is not obvious that it can. Reason: a check that always passes is not evidence.
- A check only reads. `run.mjs check` refuses a command that changed the artifact.
- Recompute numbers by a different route than the artifact used (a different formula, tool or order). Reason: the same route repeats the same mistake.
- A requirement that physically cannot be checked here (real device feel, a production system, a person's sign-off, a legal reading) is UNVERIFIABLE with an owner check. Never mark it VERIFIED.

## 4. Implicit requirements by kind of task

Go through every line for the kind of task, and for each kind the artifact touches. Each line that applies becomes a requirement; each line that does not gets no row.

Code, scripts, functions:
- Inputs: empty, one, many, the maximum, invalid, null or missing, unicode, very long, whitespace, negative, zero.
- Time: time zones, daylight saving, leap days, inclusive or exclusive ends, clock order.
- Errors: every failure path has a defined result (exit code, error type, message); nothing fails silently.
- State: idempotent when rerun; safe on partial failure; resources closed.
- Concurrency, when the code runs concurrently: no lost update, no double processing.
- The project's existing tests, type check and lint still pass (must-not-break).
- No behaviour changes outside the scope: callers and dependents keep their results.

Queries, data transforms, migrations:
- Row counts reconcile: in = out + rejected, with the rejected rows listed.
- Keys stay unique; joins neither drop nor duplicate rows unless a requirement says so.
- Nulls, duplicates and type conversions handled as a source says; money never in floating point; the rounding rule named.
- A migration runs forward and back on a copy, and a rerun changes nothing.
- Run against a copy or a fixture, never live data.

Numbers, calculations, analyses:
- Every number recomputed from the raw inputs by a second route.
- Units, currency and period stated and consistent; percentages name their base.
- Parts sum to their totals; rounding done once, at the end, unless a source says otherwise.

Documents, answers, text:
- Every factual claim traced to a source quote; nothing claimed beyond the sources.
- Names, versions, numbers, dates, commands and paths exact.
- Every link resolves; every command or procedure runs as written on a scratch copy.
- No internal contradiction; one term per concept.
- The question asked is the question answered.

Configuration and infrastructure:
- Validates against its schema or tool (`--validate`, `plan`, dry run).
- Each value traced to its source; defaults made explicit where a source requires it.
- No secret in the file; no production target unless the owner named it.

Conversions and translations:
- Every field or sentence present; a round trip returns the original where the format allows it.
- Encoding, line endings and number formats as the target expects.

## 5. Ambiguity

An ambiguity matters when two readings give two different artifacts. For each one, write both readings, what each would produce, and the one you would pick with the reason. Ask every such question in one message, then `run.mjs set <run> state waiting-owner` and end the turn.
- A reading that changes nothing in the artifact is not worth a question.
- A headless run with no owner present marks the requirement BLOCKED (`question: Q<n>`) and goes on with the rest.
- Never resolve an ambiguity by picking the reading that is easier to make pass.

## 6. Lock and amendments

Lock SPEC.md with `run.mjs lock <run> SPEC.md` after the critic and before any evidence exists. Reason: requirements written after seeing the results get fitted to them.

After a lock, SPEC.md may only grow. Append `## Amendment <n>` with its reason, then lock again. Allowed reasons:
- the owner answered a question (quote the answer);
- a checker or the critic found a requirement a source supports (cite the source);
- a WEAK finding was accepted as an improvement (`fix.md`).
A requirement is never deleted or reworded. To retire one, only the owner can: append `- R<n> WAIVED owner: "<their words>"`. Evidence written before an amendment stays valid only for the requirements it names and only while the artifact hash is unchanged.
