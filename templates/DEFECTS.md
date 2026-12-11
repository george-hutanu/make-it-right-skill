# Defects

One row per triaged finding (several findings that name one defect share a row: list them all in `from`).
from: `self` for a failed requirement, else `r<round>/checker-<k>:F<n>`, comma-separated.
Kind: WRONG, MISSING, EXTRA, UNCLEAR, WEAK. Status: OPEN, FIXED, REJECTED, DISPUTED, OUT-OF-SCOPE.
FIXED: the D-check evidence from the final version. REJECTED: the counter-evidence. No `|` inside a cell.

| id | from | req | where | defect (kind: what is wrong) | status | evidence |
|---|---|---|---|---|---|---|
