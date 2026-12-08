# Questions

## M1.1 — Normalised model warning type

The TDD specifies `Session.warnings: ParseWarning[]` but never defines `ParseWarning`. What exact fields and types should a parse warning have (including its source line number and warning category, if any)? M1.1 asks for model types exactly as in the TDD, so defining this type without a specification would set an unreviewed parser contract.
