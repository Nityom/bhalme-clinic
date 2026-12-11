'use client';

import { useMemo, useRef, useState } from 'react';
import { Check, Edit2, Plus, Trash2, Undo2 } from 'lucide-react';
import PrescriptionFieldRow from './PrescriptionFieldRow';
import {
  DEFAULT_FIELD_SUGGESTIONS,
  getCustomPairs,
  getFieldSuggestions,
  getSavedPair,
  recordFieldHistory,
  savePair,
} from '@/lib/clinicalFieldPairs';
import {
  EMPTY_REFERRAL,
  formatReferralEntryDisplay,
  parseReferralsFromLegacyFields,
  ReferralEntry,
  serializeReferralsToLegacyFields,
} from '@/lib/clinicalStructuredText';

const REFERRAL_PAIR_KEY = 'bhalme_custom_referral_links_v1';

interface LegacyReferralValue {
  name: string;
  speciality: string;
  phone: string;
  email: string;
}

const SPECIALITIES = [
  'Orthopaedics', 'Gynaecology', 'General Medicine', 'General Surgery', 'Pediatrics',
  'Cardiology', 'Neurology', 'ENT', 'Dermatology', 'Radiology', 'Physiotherapy', 'Other',
];
const fieldClass = 'mt-1 h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-normal text-slate-900 outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600';

export default function PrescriptionReferralField({ value, onChange, onRestore }: {
  value: LegacyReferralValue;
  onChange: (value: LegacyReferralValue) => void;
  onRestore?: () => void;
}) {
  const referrals = useMemo(() => parseReferralsFromLegacyFields(value), [value]);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [isAddingAnother, setIsAddingAnother] = useState(false);
  const [draft, setDraft] = useState<ReferralEntry | null>(null);
  const [error, setError] = useState('');
  const [historyVersion, setHistoryVersion] = useState(0);
  const doctorInput = useRef<HTMLInputElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);

  const fields = draft ?? EMPTY_REFERRAL;
  const showEditor = referrals.length === 0 || editingIdx !== null || isAddingAnother;

  const doctorSuggestions = useMemo(() => {
    void historyVersion;
    const savedReferrals = getCustomPairs<ReferralEntry>(REFERRAL_PAIR_KEY);
    return getFieldSuggestions('referral', 'doctor_name', [], Object.keys(savedReferrals));
  }, [historyVersion]);

  const reasonSuggestions = useMemo(() => {
    void historyVersion;
    return getFieldSuggestions('referral', 'reason', DEFAULT_FIELD_SUGGESTIONS.referral.reason);
  }, [historyVersion]);

  const getEntry = (candidate: ReferralEntry): ReferralEntry => ({
    name: candidate.name.trim().replace(/^dr\.?\s+/i, ''),
    speciality: candidate.speciality.trim(),
    reason: candidate.reason.trim(),
    phone: candidate.phone.trim(),
    email: candidate.email.trim(),
  });

  const publish = (entry: ReferralEntry) => {
    const index = editingIdx ?? referrals.length;
    const next = [...referrals];
    next[index] = entry;
    onChange(serializeReferralsToLegacyFields(next));
    setEditingIdx(index);
  };

  const remember = (entry: ReferralEntry) => {
    savePair(REFERRAL_PAIR_KEY, entry.name, entry);
    recordFieldHistory('referral', 'doctor_name', entry.name);
    if (entry.reason) recordFieldHistory('referral', 'reason', entry.reason);
    setHistoryVersion((version) => version + 1);
  };

  const update = (field: keyof ReferralEntry, text: string) => {
    const pair = field === 'name' ? getSavedPair<ReferralEntry>(REFERRAL_PAIR_KEY, text.replace(/^dr\.?\s+/i, '')) : undefined;
    const next = { ...fields, ...pair, [field]: text };
    setDraft(next);
    setError('');
    const entry = getEntry(next);
    if (entry.name && !emailInput.current?.validity.typeMismatch) publish(entry);
  };

  const commit = () => {
    const entry = getEntry(fields);
    if (!entry.name) {
      setError('Enter the referring doctor’s name.');
      doctorInput.current?.focus();
      return;
    }

    if (emailInput.current?.validity.typeMismatch) {
      setError('Enter a valid email address.');
      emailInput.current.focus();
      return;
    }

    publish(entry);
    remember(entry);
    setDraft(null);
    setEditingIdx(null);
    setIsAddingAnother(false);
    setError('');
  };

  const removeAt = (idx: number) => {
    const nextList = referrals.filter((_, i) => i !== idx);
    onChange(serializeReferralsToLegacyFields(nextList));
    if (editingIdx === idx) {
      setDraft(null);
      setEditingIdx(null);
      setIsAddingAnother(false);
    } else if (editingIdx !== null && idx < editingIdx) {
      setEditingIdx(editingIdx - 1);
    }
  };

  return (
    <PrescriptionFieldRow
      title="Referred to"
      actions={
        <>
          {onRestore && (
            <button
              type="button"
              title="Restore previous referral"
              onClick={() => {
                onRestore();
                setDraft(null);
                setEditingIdx(null);
                setIsAddingAnother(false);
              }}
              className="rounded p-1 hover:bg-emerald-50 hover:text-emerald-700"
            >
              <Undo2 className="size-3.5" />
            </button>
          )}
          {referrals.length > 0 && !showEditor && (
            <button
              type="button"
              onClick={() => {
                setEditingIdx(null);
                setDraft({ ...EMPTY_REFERRAL });
                setIsAddingAnother(true);
                setError('');
              }}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Plus className="size-3" /> Add More
            </button>
          )}
          {referrals.length > 0 && (
            <button
              type="button"
              title="Clear all referrals"
              onClick={() => {
                onChange({ name: '', speciality: '', phone: '', email: '' });
                setDraft(null);
                setEditingIdx(null);
                setIsAddingAnother(false);
              }}
              className="rounded p-1 hover:bg-rose-50 hover:text-rose-700"
            >
              <Trash2 className="size-3.5" />
            </button>
          )}
        </>
      }
    >
      <div className="space-y-2">
        {referrals.length > 0 && (
          <div className="space-y-1.5">
            {referrals.map((item, idx) => (
              <div
                key={`${item.name}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2"
              >
                <div className="flex min-w-0 items-start gap-2 text-sm">
                  <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-emerald-700" />
                  <div className="min-w-0 [overflow-wrap:anywhere] text-slate-800">
                    <span className="font-semibold text-slate-900">
                      {referrals.length > 1 ? `${idx + 1}. ` : ''}
                      {/^dr\.?\s/i.test(item.name) ? item.name : `Dr. ${item.name}`}
                    </span>
                    <span className="ml-2 text-slate-600">
                      {[
                        item.speciality,
                        item.reason ? `Reason: ${item.reason}` : '',
                        item.phone,
                        item.email,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    {!item.speciality && !item.reason && !item.phone && !item.email && (
                      <span className="sr-only">{formatReferralEntryDisplay(item)}</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingAnother(false);
                      setEditingIdx(idx);
                      setDraft({ ...item });
                      setError('');
                    }}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-emerald-800 hover:bg-emerald-100"
                  >
                    <Edit2 className="size-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    aria-label="Remove referral"
                    title="Remove referral"
                    onClick={() => removeAt(idx)}
                    className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {showEditor && (
          <div
            onBlur={(event) => {
              if (!draft || event.currentTarget.contains(event.relatedTarget)) return;
              const entry = getEntry(fields);
              if (entry.name && !emailInput.current?.validity.typeMismatch) remember(entry);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
                event.preventDefault();
                commit();
              }
            }}
          >
            <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-2 xl:grid-cols-[1.15fr_0.9fr_1.3fr_0.85fr_1fr_auto]">
              <label className="min-w-0 text-xs font-semibold text-slate-600">
                Doctor Name
                <input
                  ref={doctorInput}
                  list="rx-referral-doctors"
                  className={fieldClass}
                  value={fields.name}
                  onChange={(event) => update('name', event.target.value)}
                  placeholder="Doctor name"
                />
                <datalist id="rx-referral-doctors">
                  {doctorSuggestions.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </label>
              <label className="min-w-0 text-xs font-semibold text-slate-600">
                Speciality
                <select
                  className={fieldClass}
                  value={fields.speciality}
                  onChange={(event) => update('speciality', event.target.value)}
                >
                  <option value="">Select speciality</option>
                  {fields.speciality && !SPECIALITIES.includes(fields.speciality) && (
                    <option>{fields.speciality}</option>
                  )}
                  {SPECIALITIES.map((speciality) => (
                    <option key={speciality}>{speciality}</option>
                  ))}
                </select>
              </label>
              <label className="min-w-0 text-xs font-semibold text-slate-600">
                Reason / Cause
                <input
                  list="rx-referral-reasons"
                  className={fieldClass}
                  value={fields.reason}
                  onChange={(event) => update('reason', event.target.value)}
                  placeholder="Reason for referral"
                />
                <datalist id="rx-referral-reasons">
                  {reasonSuggestions.map((reason) => (
                    <option key={reason} value={reason} />
                  ))}
                </datalist>
              </label>
              <label className="min-w-0 text-xs font-semibold text-slate-600">
                Phone
                <input
                  type="tel"
                  className={fieldClass}
                  value={fields.phone}
                  onChange={(event) => update('phone', event.target.value)}
                  placeholder="+91"
                />
              </label>
              <label className="min-w-0 text-xs font-semibold text-slate-600">
                Email
                <input
                  ref={emailInput}
                  type="email"
                  className={fieldClass}
                  value={fields.email}
                  onChange={(event) => update('email', event.target.value)}
                  placeholder="Email address"
                />
              </label>
              <div className="flex flex-wrap items-center gap-2 sm:col-span-2 xl:col-span-1">
                <button
                  type="button"
                  onClick={commit}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold whitespace-nowrap text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                >
                  {editingIdx !== null ? <Check className="size-4" /> : <Plus className="size-4" />}
                  {editingIdx !== null ? 'Done' : 'Add referral'}
                </button>
                {editingIdx === null && isAddingAnother && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(null);
                      setEditingIdx(null);
                      setIsAddingAnother(false);
                      setError('');
                    }}
                    className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
            {error && (
              <p role="alert" className="mt-1.5 text-xs font-semibold text-rose-700">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </PrescriptionFieldRow>
  );
}
