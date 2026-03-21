// password / secret / token / api_key assignments. Only the value (group 1) is redacted.
// Values that are already a redaction token are skipped so scanning is idempotent.
export default [
  {
    id: 'credential-assignment',
    regex: /\b[\w.-]*(?:password|passwd|secret|token|api[_-]?key)[\w.-]*["']?\s*[:=]\s*["']?(?!\[REDACTED:)([^\s"',;]{6,})/gi,
    group: 1,
  },
];
