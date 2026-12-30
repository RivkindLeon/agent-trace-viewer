import type { Session } from './model.ts';

export type RedactionPattern = 'privateKey' | 'secretAssignment' | 'secretField' |
  'credentialPrefix' | 'email' | 'homePath';

export type RedactionReport = { counts: Record<RedactionPattern, number> };

const secretName = /TOKEN|SECRET|PASSWORD|KEY/i;
const privateKey = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;
const assignment = /(?<![A-Za-z0-9_])((?:[A-Za-z_][A-Za-z0-9_]*)?(?:TOKEN|SECRET|PASSWORD|KEY)[A-Za-z0-9_]*\s*=\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;]+)/gi;
const credential = /\b(?:sk-|gh[pousr]_|github_pat_|glpat-|xox|AKIA|AIza)[A-Za-z0-9_-]+/g;
const email = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const home = /\/(?:Users|home)\/[^/\\\s"'`]+/g;

function redactText(text: string, counts: RedactionReport['counts']): string {
  return text
    .replace(privateKey, () => { counts.privateKey++; return '[REDACTED PRIVATE KEY]'; })
    .replace(assignment, (_match, prefix: string) => {
      counts.secretAssignment++;
      return `${prefix}[REDACTED]`;
    })
    .replace(credential, () => { counts.credentialPrefix++; return '[REDACTED]'; })
    .replace(email, () => { counts.email++; return '[REDACTED EMAIL]'; })
    .replace(home, () => { counts.homePath++; return '~'; });
}

function redactValue(value: unknown, counts: RedactionReport['counts']): unknown {
  if (typeof value === 'string') return redactText(value, counts);
  if (Array.isArray(value)) return value.map(item => redactValue(item, counts));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    const safeKey = redactText(key, counts);
    if (secretName.test(key)) {
      counts.secretField++;
      return [safeKey, '[REDACTED]'];
    }
    return [safeKey, redactValue(item, counts)];
  }));
  return value;
}

/** Return a deep redacted copy; the normalized source session is never changed. */
export function redactSession(session: Session): { session: Session; report: RedactionReport } {
  const report: RedactionReport = { counts: {
    privateKey: 0, secretAssignment: 0, secretField: 0, credentialPrefix: 0, email: 0, homePath: 0,
  } };
  return { session: redactValue(session, report.counts) as Session, report };
}
