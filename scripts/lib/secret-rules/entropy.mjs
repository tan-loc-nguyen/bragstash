// Secondary signal: long mixed-case alphanumeric tokens. Allows git SHAs (40 hex), 64-hex digests and UUIDs.
const HEX = /^[0-9a-fA-F]+$/;
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export default [
  {
    id: 'high-entropy',
    regex: /[A-Za-z0-9+_=-]{32,}/g,
    accept(token) {
      if (UUID.test(token)) return false;
      if (HEX.test(token) && (token.length === 40 || token.length === 64)) return false;
      return /[a-z]/.test(token) && /[A-Z]/.test(token) && /[0-9]/.test(token);
    },
  },
];
