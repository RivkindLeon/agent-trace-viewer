# Questions

## M1.1 — Normalised model warning type

The TDD specifies `Session.warnings: ParseWarning[]` but never defines `ParseWarning`. What exact fields and types should a parse warning have (including its source line number and warning category, if any)? M1.1 asks for model types exactly as in the TDD, so defining this type without a specification would set an unreviewed parser contract.

## M1.5 — Claude Code `Write` file operation

The normalised model requires each file operation to be `read`, `edit`, `create`, or `delete`, but the TDD does not specify which operation to emit for Claude Code's `Write` tool. Its input identifies a path and content but does not indicate whether the file already exists; `Write` can both create and overwrite. Should every `Write` be classified as `create`, every `Write` as `edit`, or should the parser infer creation only when the session provides explicit evidence that the file did not exist? If inference is intended, what evidence and fallback operation should it use?
