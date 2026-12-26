#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const base = process.argv[2] || 'origin/main';
const run = (args) => {
  const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    console.error(`Privacy check could not inspect Git history (${args[0]}).`);
    process.exit(2);
  }
  return result.stdout;
};

if (!run(['rev-parse', '--verify', `${base}^{commit}`]).trim()) {
  console.error(`Privacy check base is not a commit: ${base}`);
  process.exit(2);
}

const commits = run(['rev-list', '--reverse', `${base}..HEAD`]).trim().split(/\r?\n/).filter(Boolean);
if (commits.length === 0) {
  console.log(`Privacy check passed: no commits after ${base}.`);
  process.exit(0);
}

const blockedPaths = [
  /(^|\/)(?:\.auth|auth-state|private-logs|checkpoints|sessions|\.ai-memory)(\/|$)/i,
  /(?:^|\/)(?:storageState|cookies?|localStorage|sessionStorage)(?:[-_.][^/]*)?\.json$/i,
  /(?:^|\/)(?:student|user|production)[-_ ]?(?:data|export|dump|backup)(?:[-_.\/]|$)/i,
  /(?:^|\/)(?:liveBoards|presence|gameplay|rtdb)[-_ ]?(?:dump|export|snapshot|backup)(?:[-_.\/]|$)/i,
  /(?:^|\/)(?:private[-_. ]?ai[-_. ]?(?:logs?|activity)|ai[-_. ]?(?:activity|session)[-_. ]?logs?)(?:[-_.\/]|$)/i,
];
const contentRules = [
  ['personal Windows path', /\b[A-Z]:\\Users\\(?!<|%)[^\\\s"'`<>]+/i],
  ['personal Unix home path', /\/Users\/(?!<|%)[A-Za-z0-9._-]+\/|\/home\/(?!<|%)[A-Za-z0-9._-]+\//],
  ['private key material', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i],
  ['credential token', /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b/],
  ['credential assignment', /\b(?:password|client_secret|private_key|access_token|refresh_token)\s*[=:]\s*["']?[^\s"']{8,}/i],
  ['email address', /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i],
  ['authentication state payload', /["'](?:cookies|origins)["']\s*:\s*\[/i],
];

const findings = new Set();
for (const commit of commits) {
  const names = run(['diff-tree', '--no-commit-id', '--name-only', '-r', '-z', commit]).split('\0').filter(Boolean);
  for (const path of names) {
    if (blockedPaths.some((rule) => rule.test(path))) findings.add(`${commit.slice(0, 12)} ${path}: blocked sensitive path`);
  }
  const patch = run(['show', '--format=', '--no-ext-diff', '--unified=0', '--no-renames', commit]);
  for (const line of patch.split(/\r?\n/)) {
    if (!line.startsWith('+') || line.startsWith('+++')) continue;
    const added = line.slice(1);
    for (const [category, rule] of contentRules) {
      if (rule.test(added)) {
        const file = names.find((candidate) => patch.includes(`+++ b/${candidate}`)) || '(changed file)';
        findings.add(`${commit.slice(0, 12)} ${file}: ${category}`);
      }
    }
  }
}

if (findings.size) {
  console.error('Privacy check failed. Findings contain categories and file names only:');
  for (const finding of findings) console.error(`- ${finding}`);
  process.exit(1);
}
console.log(`Privacy check passed: ${commits.length} outgoing commit(s) after ${base}.`);
