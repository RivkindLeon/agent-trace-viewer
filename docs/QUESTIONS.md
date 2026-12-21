# Questions

## M1.1 — Normalised model warning type

The TDD specifies `Session.warnings: ParseWarning[]` but never defines `ParseWarning`. What exact fields and types should a parse warning have (including its source line number and warning category, if any)? M1.1 asks for model types exactly as in the TDD, so defining this type without a specification would set an unreviewed parser contract.

## M1.4 — Claude metadata record shapes

The TDD names Claude Code `pr-link`, `custom-title`, and `cost-state` records, but does not specify their fields or how they map to `Session.links`, `Session.title`, and `Session.cost`. Please provide synthetic examples of each record shape and the intended mapping, including the cost field/unit, whether an explicit cost is always `estimated: false`, and how repeated metadata records should be resolved. This is needed to generate the `claude-subagent` fixture without guessing the input format or parser contract.
