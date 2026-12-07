import type { PrescriptionTypingLanguage } from './prescriptionTransliteration';

const phrases = {
  mr: [
    ['जेवण झाल्यावर', 'jevan zalyavar', 'jevan jhalyavar', 'jewan zalyavar'],
    ['जेवणानंतर', 'jevananantar', 'jevan nantar'],
    ['जेवणाआधी', 'jevan aadhi', 'jevanapurvi'],
    ['सकाळी नाश्त्यानंतर', 'sakali nashtyanantar'],
    ['पाण्यासोबत घ्यावे', 'pani sobat ghyave', 'panyasobat ghyave'],
  ],
  hi: [
    ['खाने के बाद', 'khane ke baad', 'khana khane ke baad'],
    ['खाने से पहले', 'khane se pehle'],
    ['पानी के साथ लें', 'pani ke saath lein'],
  ],
} as const;

export function getMedicineNoteSuggestions(text: string, language: PrescriptionTypingLanguage, presets: string[]) {
  const query = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!query) return [];

  const localized = language === 'en' ? [] : phrases[language]
    .filter(([phrase, ...aliases]) => phrase !== query &&
      (phrase.startsWith(query) || aliases.some((alias) => alias.startsWith(query))))
    .map(([phrase]) => phrase);
  const matchingPresets = presets.filter((note) => {
    const normalized = note.toLowerCase();
    return normalized !== query && normalized.includes(query);
  });
  return [...new Set([...localized, ...matchingPresets])].slice(0, 5);
}
