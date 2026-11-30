import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve, relative, join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Finding = { file: string; line: number; rule: string };

const forbidden = [
  { rule: 'credential prefix', pattern: /\b(?:sk-|ghp_|github_pat_|glpat-|xox|AKIA|AIza)[A-Za-z0-9_-]+/g },
  { rule: 'private key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { rule: 'secret assignment', pattern: /\b[A-Za-z_][A-Za-z0-9_]*(?:TOKEN|SECRET|PASSWORD|KEY)[A-Za-z0-9_]*\s*=\s*\S+/gi },
  { rule: 'email address', pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
];

function lineAt(text: string, offset: number): number {
  return 1 + (text.slice(0, offset).match(/\n/g)?.length ?? 0);
}

function inspect(text: string, file: string): Finding[] {
  const findings: Finding[] = [];
  for (const match of text.matchAll(/\/(?:home|Users)\/([^/\\\s"'`]+)/g)) {
    if (match[1] !== 'demo') {
      findings.push({ file, line: lineAt(text, match.index), rule: 'non-demo home path' });
    }
  }

  // The redaction fixture deliberately contains fake secrets, but may not use real home paths.
  if (file === 'redaction' || file.startsWith('redaction/')) return findings;
  for (const { rule, pattern } of forbidden) {
    for (const match of text.matchAll(pattern)) {
      findings.push({ file, line: lineAt(text, match.index), rule });
    }
  }
  return findings;
}

export function checkFixtures(root = resolve('fixtures')): Finding[] {
  if (!existsSync(root)) return [];
  const findings: Finding[] = [];

  function visit(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      const file = relative(root, path).replaceAll('\\', '/');
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile()) findings.push(...inspect(readFileSync(path, 'utf8'), file));
      else findings.push({ file, line: 1, rule: 'non-regular fixture entry' });
    }
  }

  visit(root);
  return findings;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const findings = checkFixtures();
  for (const { file, line, rule } of findings) {
    // Never echo matched content: CI output must not reveal a leaked fixture secret.
    console.error(`fixtures/${file}:${line}: ${rule}`);
  }
  if (findings.length) process.exitCode = 1;
  else console.log('Fixture guard passed');
}
