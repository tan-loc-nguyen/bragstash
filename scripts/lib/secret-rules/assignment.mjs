// password / secret / token / api_key assignments. Only the value is redacted: a quoted value runs
// to its closing quote, an unquoted one to whitespace; backslash escapes are honoured. Anchored on the keyword (no leading
// [\w.-]* prefix, which was quadratic). Values already redacted are skipped so scanning is idempotent.
export default [
  {
    id: 'credential-assignment',
    regex: /(?:password|passwd|secret|token|api[_-]?key)["']?[ \t]*[:=][ \t]*(?:"(?!\[REDACTED:)((?:\\.|[^"\\\n]){6,})"|'(?!\[REDACTED:)((?:\\.|[^'\\\n]){6,})'|`(?!\[REDACTED:)((?:\\.|[^`\\\n]){6,})`|(?!\[REDACTED:)([^\s"'`]\S{5,}))/gi,
    groups: [1, 2, 3, 4],
  },
];
