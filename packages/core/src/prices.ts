import type { Session } from './model.ts';

type TokenPrices = { input: number; output: number; cacheRead: number; cacheWrite: number };

/** USD per million tokens, standard API tier; reviewed 2026-12-28.
 * Sources: https://platform.claude.com/docs/en/about-claude/pricing
 *          https://platform.openai.com/pricing/
 * Cache writes use the shortest published TTL (Claude 5m, OpenAI 30m).
 */
export const prices: Readonly<Record<string, TokenPrices>> = {
  'claude-sonnet-4-5-20250929': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  'claude-sonnet-4-6': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  'claude-opus-4-5-20251101': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-haiku-4-5-20251001': { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
  'gpt-4.1': { input: 2, output: 8, cacheRead: 0.5, cacheWrite: 2 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6, cacheRead: 0.1, cacheWrite: 0.4 },
  'gpt-6.1-sol': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'gpt-6-luna': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

/** Estimate only when the entire session can be assigned to one listed model. */
export function estimateSessionCost(session: Session): Session['cost'] | undefined {
  if (session.cost) return session.cost;
  if (session.models.length !== 1) return undefined;
  const model = session.models[0]!;
  const rate = prices[model];
  if (!rate) return undefined;
  const { input, output, cacheRead, cacheWrite } = session.usage;
  if (input + output + cacheRead + cacheWrite === 0) return undefined;
  // Codex input_tokens includes cached input; Claude and OpenClaw expose separate fresh/cache counters.
  const freshInput = session.source === 'codex' ? Math.max(0, input - cacheRead - cacheWrite) : input;
  const usd = (freshInput * rate.input + output * rate.output +
    cacheRead * rate.cacheRead + cacheWrite * rate.cacheWrite) / 1_000_000;
  return Number.isFinite(usd) ? { usd, estimated: true } : undefined;
}
