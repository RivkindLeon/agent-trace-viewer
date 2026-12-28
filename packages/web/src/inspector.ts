export function formatToolInput(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input === undefined) return 'No input recorded';
  try { return JSON.stringify(input, null, 2) ?? String(input); }
  catch { return 'Unable to display tool input'; }
}

export function outputPreview(output: string, showAll: boolean, limit = 4_000):
  { text: string; truncated: boolean } {
  const truncated = output.length > limit;
  return { text: truncated && !showAll ? output.slice(0, limit) + '\n…' : output, truncated };
}
