// In-repo rules for token shapes the secretlint preset misses or is too lenient about.
// Patterns are ported in spirit from gitleaks (MIT License, Copyright (c) 2019 Zachary Rice):
// https://github.com/gitleaks/gitleaks - rules aws-access-token, github-fine-grained-pat,
// gcp-api-key, private-key, jwt. Vendored here; nothing is fetched at runtime.
export default [
  { id: 'aws-access-key', regex: /\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z2-7]{16}\b/g },
  { id: 'github-fine-grained-pat', regex: /\bgithub_pat_[A-Za-z0-9_]{22,}/g },
  { id: 'google-api-key', regex: /\bAIza[0-9A-Za-z_-]{35}/g },
  {
    id: 'private-key',
    // Unterminated blocks are redacted to the end of the text: a miss is worse than over-redaction.
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g,
  },
  { id: 'jwt', regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g },
];
