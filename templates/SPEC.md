# Spec

Task (the owner's words, verbatim): <quote>
Purpose (one sentence: what the result is for): <purpose>
Mode: <do | check>. Artifact: <paths>.

## Sources

Strongest first. Each with path or URL.
- S1: <the owner's words in this conversation>
- S2: <ticket, spec, contract, data, docs or tests>

## Requirements

One line each. Kinds: explicit, implicit, invariant, must-not-break, format.
Format: `- R<n> [<kind>]: <one checkable statement>. Source: <S-id, path:line or URL> "<quote, 15 words at most>". Check: <command | compare | checker>.`

- R1 [explicit]: <statement>. Source: S1 "<quote>". Check: command `<command>`.

## Out of scope

- <what this run will not touch>

## Open questions

- Q1: <question>. Reading A: <result>. Reading B: <result>. I would pick <A|B> because <reason>.

<!-- After the lock, only append below this line: "## Amendment <n>" with its reason, then new R lines,
     or "- R<n> WAIVED owner: "<quote>"". Run `run.mjs lock <run> SPEC.md` after each amendment. -->
