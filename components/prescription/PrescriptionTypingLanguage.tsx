'use client';

import { createContext, useContext, useId, useState, type ReactNode } from 'react';
import { Languages } from 'lucide-react';
import type { PrescriptionTypingLanguage } from '@/lib/prescriptionTransliteration';

const TypingLanguageContext = createContext<{
  language: PrescriptionTypingLanguage;
  setLanguage: (language: PrescriptionTypingLanguage) => void;
} | null>(null);

export function PrescriptionTypingLanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<PrescriptionTypingLanguage>('en');
  return (
    <TypingLanguageContext.Provider value={{ language, setLanguage }}>
      {children}
    </TypingLanguageContext.Provider>
  );
}

export function usePrescriptionTypingLanguage() {
  return useContext(TypingLanguageContext)?.language ?? 'en';
}

export function PrescriptionTypingLanguagePicker() {
  const context = useContext(TypingLanguageContext);
  const id = useId();
  if (!context) return null;

  return (
    <label htmlFor={id} className="inline-flex h-9 min-w-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-2xs focus-within:ring-2 focus-within:ring-emerald-600">
      <Languages className="size-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
      <span className="whitespace-nowrap text-slate-500">Language</span>
      <select
        id={id}
        aria-label="Prescription typing language"
        value={context.language}
        onChange={(event) => context.setLanguage(event.target.value as PrescriptionTypingLanguage)}
        className="min-w-0 cursor-pointer rounded bg-white py-0.5 text-xs font-bold text-slate-800 outline-none"
      >
        <option value="en">English</option>
        <option value="hi">Hindi · हिंदी</option>
        <option value="mr">Marathi · मराठी</option>
      </select>
    </label>
  );
}
