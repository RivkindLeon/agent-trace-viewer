# Questions

## M1.1 — Normalised model warning type

The TDD specifies `Session.warnings: ParseWarning[]` but never defines `ParseWarning`. What exact fields and types should a parse warning have (including its source line number and warning category, if any)? M1.1 asks for model types exactly as in the TDD, so defining this type without a specification would set an unreviewed parser contract.

## M2.2 — Codex record-to-step and usage mapping

The TDD lists Codex record types but does not define how their payloads map to the normalised model. Please specify the mapping for `response_item.message`, `reasoning`, `function_call`, `function_call_output`, `custom_tool_call`, `custom_tool_call_output`, and `web_search_call`, plus `event_msg.agent_message` and `turn_aborted`. In particular, should `agent_message` create an assistant step when the same text also appears in a `response_item.message`, and should `turn_aborted` create a step or only affect session outcome?

For `event_msg.token_count`, should `Session.usage` use cumulative `total_token_usage` (the latest valid total), the sum of `last_token_usage`, or another rule? Which record owns each step's per-request `usage`, and how should `cached_input_tokens` and `reasoning_output_tokens` map to `Usage`? Please also define how tool-output errors and unpaired `web_search_call` records should be identified. Without these rules, M2.2's fixtures and parser would establish incompatible contracts by guesswork.
