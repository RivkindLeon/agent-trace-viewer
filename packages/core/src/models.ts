/** Published API context windows, in tokens. Unknown models are intentionally omitted.
 * Reviewed 2026-12-30:
 * https://platform.claude.com/docs/en/models/overview
 * https://developers.openai.com/api/docs/models/gpt-4.1
 * https://developers.openai.com/api/docs/models/gpt-4.1-mini
 */
export const modelWindows: Readonly<Record<string, number>> = {
  'claude-sonnet-4-5-20250929': 200_000,
  'claude-sonnet-4-6': 1_000_000,
  'claude-opus-4-5-20251101': 200_000,
  'claude-haiku-4-5-20251001': 200_000,
  'gpt-4.1': 1_047_576,
  'gpt-4.1-mini': 1_047_576,
};
