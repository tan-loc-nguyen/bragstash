// STUB. Phase 2 replaces this with the secretlint-backed scanner; the signature stays.
export async function scanText(text) {
  return { redacted: text, findings: [], unredactable: false };
}
