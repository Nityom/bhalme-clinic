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

export function PrescriptionTypingLanguagePicker({ compact = false }: { compact?: boolean }) {
  const context = useContext(TypingLanguageContext);
  const id = useId();
  if (!context) return null;

  return (
    <label htmlFor={id} className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 focus-within:ring-2 focus-within:ring-emerald-600">
      <Languages className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
      {!compact && <span>Typing language</span>}
      <select
        id={id}
        aria-label="Prescription typing language"
        value={context.language}
        onChange={(event) => context.setLanguage(event.target.value as PrescriptionTypingLanguage)}
        className="min-w-0 cursor-pointer rounded bg-white py-0.5 text-xs text-slate-800 outline-none"
      >
        <option value="en">English</option>
        <option value="hi">Hindi · हिंदी</option>
        <option value="mr">Marathi · मराठी</option>
      </select>
    </label>
  );
}
