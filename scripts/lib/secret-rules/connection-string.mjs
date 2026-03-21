// scheme://user:password@host - the whole URL is redacted, never just the password.
export default [
  { id: 'connection-string', regex: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:[^\s@/'"]+@[^\s'"]+/gi },
];
