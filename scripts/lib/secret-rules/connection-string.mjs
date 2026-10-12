// scheme://user:password@host - the whole URL is redacted, never just the password.
// The scheme length is bounded so a long run of scheme-like characters cannot go quadratic.
export default [
  { id: 'connection-string', regex: /[a-z][a-z0-9+.-]{0,31}:\/\/[^\s:/@'"]+:[^\s@/'"]+@[^\s'"]+/gi },
];
