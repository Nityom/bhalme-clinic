import { getSuggestions, transliterate } from 'indic-transliterator';
import { getCachedCustomTranslations } from '@/lib/clinicSettings';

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
  const lower = word.toLowerCase();
  const customMatches = getCachedCustomTranslations()
    .filter((entry) => {
      const en = (entry.english || '').trim().toLowerCase();
      return en && (en === lower || en.startsWith(lower));
    })
    .map((entry) => {
      const raw = (language === 'hi' ? entry.hindi || entry.marathi : entry.marathi || entry.hindi || '').trim();
      if (!raw) return '';
      return /[\u0900-\u097f]/.test(raw) ? raw : transliterate(raw.toLowerCase(), 'devanagari');
    })
    .filter(Boolean);

  const dictionary: Record<string, string> = commonWords[language];
  const preferred = dictionary[lower];
  const generated = getSuggestions(lower, 'devanagari');
  const devanagari = [...customMatches, preferred, ...generated].filter((candidate) => candidate && /[\u0900-\u097f]/.test(candidate));
  return [...new Set(devanagari)].slice(0, 5);
}
