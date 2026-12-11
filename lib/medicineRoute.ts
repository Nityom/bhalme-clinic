const TOPICAL_UNITS = new Set(['cream', 'ointment', 'lotion', 'gel']);

export function isTopicalMedicineUnit(unit?: string): boolean {
  return TOPICAL_UNITS.has((unit || '').trim().toLowerCase());
}

export function isMealTimingText(value?: string): boolean {
  return /(?:जेवण|नाश्त्या|उपाशीपोटी|\b(?:before|after|empty)\s+(?:food|meal|breakfast)\b)/i.test(value || '');
}
