import { getSuggestions } from 'indic-transliterator';

export type PrescriptionTypingLanguage = 'en' | 'hi' | 'mr';

const commonWords = {
  hi: { khana: 'खाना', khane: 'खाने', pani: 'पानी', baad: 'बाद', pehle: 'पहले' },
  mr: {
    jevan: 'जेवण', jewan: 'जेवण', zalyavar: 'झाल्यावर', jhalyavar: 'झाल्यावर',
    zalyaavar: 'झाल्यावर', jhalyaavar: 'झाल्यावर', jevananantar: 'जेवणानंतर',
    jevanapurvi: 'जेवणापूर्वी', sakali: 'सकाळी', sandhyakali: 'संध्याकाळी',
    ratri: 'रात्री', pani: 'पाणी', ghya: 'घ्या', lava: 'लावा',
  },
} satisfies Record<'hi' | 'mr', Record<string, string>>;

export function getPrescriptionTypingCandidates(word: string, language: PrescriptionTypingLanguage): string[] {
  if (language === 'en' || !/^[a-z]{1,40}$/i.test(word) || /^[A-Z]{2,}$/.test(word)) return [];
  const dictionary: Record<string, string> = commonWords[language];
  const preferred = dictionary[word.toLowerCase()];
  const generated = getSuggestions(word.toLowerCase(), 'devanagari');
  const devanagari = [preferred, ...generated].filter((candidate) => candidate && /[\u0900-\u097f]/.test(candidate));
  return [...new Set(devanagari)].slice(0, 5);
}
