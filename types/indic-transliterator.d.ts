declare module 'indic-transliterator' {
  export function getSuggestions(word: string, script: 'devanagari'): string[];
  export function transliterate(text: string, script: 'devanagari'): string;
}
