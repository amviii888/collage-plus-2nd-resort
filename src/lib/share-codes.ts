const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_INDIC_ZERO = 0x06f0;

export function normalizeShareCodeInput(rawCode: string): string {
  if (!rawCode || typeof rawCode !== 'string') return '';
  let ascii = '';
  for (let i = 0; i < rawCode.length; i++) {
    const code = rawCode.charCodeAt(i);
    if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      ascii += String(code - ARABIC_INDIC_ZERO);
    } else if (code >= EXTENDED_ARABIC_INDIC_ZERO && code <= EXTENDED_ARABIC_INDIC_ZERO + 9) {
      ascii += String(code - EXTENDED_ARABIC_INDIC_ZERO);
    } else {
      ascii += rawCode[i];
    }
  }
  return ascii
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, '')
    .trim()
    .toUpperCase();
}

/**
 * Generates candidate strings so students who omit dashes (e.g. "ABCD1234" vs "ABCD-1234"),
 * type lowercase, include spaces, or type Arabic numerals still match the stored Firestore code.
 */
export function buildShareCodeCandidates(rawCode: string): string[] {
  const normalized = normalizeShareCodeInput(rawCode);
  if (!normalized) return [];

  const noDash = normalized.replace(/-/g, '');
  const set = new Set<string>([normalized]);
  if (noDash) set.add(noDash);
  if (noDash.length === 8) {
    set.add(`${noDash.slice(0, 4)}-${noDash.slice(4)}`);
  }

  return Array.from(set).filter(Boolean).slice(0, 10);
}
