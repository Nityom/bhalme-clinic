'use client';

import { useRef, useState } from 'react';
import { Check, Edit2, Plus, Trash2 } from 'lucide-react';
import PrescriptionFieldRow from './PrescriptionFieldRow';
import { getCustomPairs, getSavedPair, savePair, recordFieldHistory, getFieldSuggestions } from '@/lib/clinicalFieldPairs';

const REFERRAL_PAIR_KEY = 'bhalme_custom_referral_links_v1';

interface Referral {
  [key: string]: string;
  name: string;
  speciality: string;
  phone: string;
  email: string;
}

const EMPTY_REFERRAL: Referral = { name: '', speciality: '', phone: '', email: '' };
const SPECIALITIES = [
  'Orthopaedics', 'Gynaecology', 'General Medicine', 'General Surgery', 'Pediatrics',
  'Cardiology', 'Neurology', 'ENT', 'Dermatology', 'Radiology', 'Physiotherapy', 'Other',
];
const fieldClass = 'mt-1 h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-normal text-slate-900 outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600';

export default function PrescriptionReferralField({ value, onChange }: {
  value: Referral;
  onChange: (value: Referral) => void;
}) {
  const [draft, setDraft] = useState<Referral | null>(null);
  const [error, setError] = useState('');
  const doctorInput = useRef<HTMLInputElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const fields = draft ?? EMPTY_REFERRAL;
  const hasReferral = Boolean(value.name.trim());
  const savedReferrals = getCustomPairs<Referral>(REFERRAL_PAIR_KEY);
  const doctorSuggestions = getFieldSuggestions('referral', 'doctor_name', [], Object.keys(savedReferrals));

  const update = (field: keyof Referral, text: string) => {
    const pair = field === 'name' ? getSavedPair<Referral>(REFERRAL_PAIR_KEY, text.replace(/^dr\.?\s+/i, '')) : undefined;
    setDraft((previous) => ({ ...(previous ?? EMPTY_REFERRAL), ...(pair || {}), [field]: text }));
    setError('');
  };

  const commit = () => {
    const name = fields.name.trim().replace(/^dr\.?\s+/i, '');
    if (!name) {
      setError('Enter the referring doctor’s name.');
      doctorInput.current?.focus();
      return;
    }

    if (emailInput.current?.validity.typeMismatch) {
      setError('Enter a valid email address.');
      emailInput.current.focus();
      return;
    }

    const referral = { name, speciality: fields.speciality, phone: fields.phone.trim(), email: fields.email.trim() };
    onChange(referral);
    savePair(REFERRAL_PAIR_KEY, name, referral);
    recordFieldHistory('referral', 'doctor_name', name);
    setDraft(null);
    setError('');
  };

  return (
    <PrescriptionFieldRow title="Referred to">
      {hasReferral && draft === null ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2">
          <div className="flex min-w-0 items-start gap-2 text-sm">
            <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-700" />
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <span className="font-semibold text-slate-900">{/^dr\.?\s/i.test(value.name) ? value.name : `Dr. ${value.name}`}</span>
              <span className="ml-2 text-slate-600">{[value.speciality, value.phone, value.email].filter(Boolean).join(' · ')}</span>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold">
            <button type="button" onClick={() => setDraft(value)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-emerald-800 hover:bg-emerald-100">
              <Edit2 className="size-3.5" /> Edit
            </button>
            <button type="button" aria-label="Remove referral" title="Remove referral" onClick={() => onChange(EMPTY_REFERRAL)} className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700">
              <Trash2 className="size-4" />
            </button>
          </div>
        </div>
      ) : (
        <div onKeyDown={(event) => {
          if (event.key === 'Enter' && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
            event.preventDefault();
            commit();
          }
        }}>
          <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-2 xl:grid-cols-[1.3fr_1fr_1fr_1.3fr_auto]">
            <label className="min-w-0 text-xs font-semibold text-slate-600">
              Doctor Name
              <input ref={doctorInput} list="rx-referral-doctors" className={fieldClass} value={fields.name} onChange={(event) => update('name', event.target.value)} placeholder="Doctor name" />
              <datalist id="rx-referral-doctors">{doctorSuggestions.map((name) => <option key={name} value={name} />)}</datalist>
            </label>
            <label className="min-w-0 text-xs font-semibold text-slate-600">
              Speciality
              <select className={fieldClass} value={fields.speciality} onChange={(event) => update('speciality', event.target.value)}>
                <option value="">Select speciality</option>
                {fields.speciality && !SPECIALITIES.includes(fields.speciality) && <option>{fields.speciality}</option>}
                {SPECIALITIES.map((speciality) => <option key={speciality}>{speciality}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-xs font-semibold text-slate-600">
              Phone
              <input type="tel" className={fieldClass} value={fields.phone} onChange={(event) => update('phone', event.target.value)} placeholder="+91" />
            </label>
            <label className="min-w-0 text-xs font-semibold text-slate-600">
              Email
              <input ref={emailInput} type="email" className={fieldClass} value={fields.email} onChange={(event) => update('email', event.target.value)} placeholder="Email address" />
            </label>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2 xl:col-span-1">
              <button type="button" onClick={commit} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold whitespace-nowrap text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
                {hasReferral ? <Check className="size-4" /> : <Plus className="size-4" />}
                {hasReferral ? 'Update referral' : 'Add referral'}
              </button>
              {hasReferral && <button type="button" onClick={() => { setDraft(null); setError(''); }} className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>}
            </div>
          </div>
          {error && <p role="alert" className="mt-1.5 text-xs font-semibold text-rose-700">{error}</p>}
        </div>
      )}
    </PrescriptionFieldRow>
  );
}
