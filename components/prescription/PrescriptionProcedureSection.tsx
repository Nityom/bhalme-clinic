'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Sparkles, Trash2 } from 'lucide-react';
import { getCustomPairs, getSavedPair, savePair } from '@/lib/clinicalFieldPairs';

const PROCEDURE_PAIR_KEY = 'bhalme_custom_procedure_links_v1';
type ProcedurePair = { [key: string]: string; price: string; quantity: string; date: string };

export interface TreatmentItem {
  id: number;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  date?: string;
  surgeon?: string;
}

export interface ProcedureOption {
  id: string | number;
  name: string;
  price: number;
}

interface PrescriptionProcedureSectionProps {
  dentalProcedures: ProcedureOption[];
  treatmentItems: TreatmentItem[];
  setTreatmentItems: React.Dispatch<React.SetStateAction<TreatmentItem[]>>;
  procedureEntry: { name: string; price: string; quantity: number; date: string; surgeon?: string };
  setProcedureEntry: React.Dispatch<React.SetStateAction<{ name: string; price: string; quantity: number; date: string; surgeon?: string }>>;
  applyConsultationCharge: boolean;
  setApplyConsultationCharge: (val: boolean) => void;
  consultationCharge: number;
  setConsultationCharge: (val: number) => void;
  isNewPatient: boolean;
  setRepeatPatient?: (isRepeat: boolean) => void;
  saveProcedureToCatalog: (name: string, price: number) => void;
  defaultDate?: string;
}

export default function PrescriptionProcedureSection({
  dentalProcedures,
  treatmentItems,
  setTreatmentItems,
  procedureEntry,
  setProcedureEntry,
  applyConsultationCharge,
  setApplyConsultationCharge,
  consultationCharge,
  setConsultationCharge,
  isNewPatient,
  setRepeatPatient,
  saveProcedureToCatalog,
  defaultDate = new Date().toISOString().slice(0, 10),
}: PrescriptionProcedureSectionProps) {
  const selectedTreatmentName = procedureEntry.name;
  const selectedTreatmentPrice = procedureEntry.price;
  const selectedTreatmentQty = procedureEntry.quantity;
  const selectedTreatmentDate = procedureEntry.date;
  const setSelectedTreatmentName = (name: string) => setProcedureEntry((previous) => ({ ...previous, name }));
  const setSelectedTreatmentPrice = (price: string) => setProcedureEntry((previous) => ({ ...previous, price }));
  const setSelectedTreatmentQty = (quantity: number) => setProcedureEntry((previous) => ({ ...previous, quantity }));
  const setSelectedTreatmentDate = (date: string) => setProcedureEntry((previous) => ({ ...previous, date }));
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const priceAutoFilledRef = useRef(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const priceInputRef = useRef<HTMLInputElement>(null);
  const suggestionsBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        suggestionsBoxRef.current &&
        !suggestionsBoxRef.current.contains(target) &&
        nameInputRef.current &&
        !nameInputRef.current.contains(target)
      ) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const procedureSuggestions = useMemo(() => {
    const q = selectedTreatmentName.trim().toLowerCase();
    const savedPairs = getCustomPairs<ProcedurePair>(PROCEDURE_PAIR_KEY);
    const known = new Set(dentalProcedures.map((procedure) => procedure.name.toLowerCase()));
    const pairOptions = Object.entries(savedPairs).filter(([name]) => !known.has(name)).map(([name, pair]) => ({ id: `saved-${name}`, name, price: Number(pair.price) || 0 }));
    const sorted = [...dentalProcedures, ...pairOptions].sort((a, b) => {
      if (!q) return a.name.localeCompare(b.name);
      const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1;
      const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1;
      return aStarts !== bStarts ? aStarts - bStarts : a.name.localeCompare(b.name);
    });
    return (q ? sorted.filter((p) => p.name.toLowerCase().includes(q)) : sorted).slice(0, 30);
  }, [dentalProcedures, selectedTreatmentName]);

  useEffect(() => {
    const name = selectedTreatmentName.trim();
    const price = selectedTreatmentPrice.trim();
    if (!name || !price || !Number.isFinite(Number(price)) || Number(price) < 0) return;
    const timer = setTimeout(() => {
      saveProcedureToCatalog(name, Number(price));
      savePair(PROCEDURE_PAIR_KEY, name, { price, quantity: String(selectedTreatmentQty), date: selectedTreatmentDate || defaultDate });
    }, 1000);
    return () => clearTimeout(timer);
  }, [selectedTreatmentName, selectedTreatmentPrice, selectedTreatmentQty, selectedTreatmentDate, defaultDate, saveProcedureToCatalog]);

  const handleSelectSuggestion = (proc: ProcedureOption) => {
    setSelectedTreatmentName(proc.name);
    const pair = getSavedPair<ProcedurePair>(PROCEDURE_PAIR_KEY, proc.name);
    setSelectedTreatmentPrice(pair?.price ?? String(proc.price));
    if (pair?.quantity) setSelectedTreatmentQty(Math.max(1, Number(pair.quantity) || 1));
    if (pair?.date) setSelectedTreatmentDate(pair.date);
    priceAutoFilledRef.current = true;
    setShowSuggestions(false);
    setHighlightedIdx(-1);
    setTimeout(() => {
      priceInputRef.current?.focus();
      priceInputRef.current?.select();
    }, 10);
  };

  const handleAddTreatment = (name = selectedTreatmentName, price = selectedTreatmentPrice) => {
    const nameTrimmed = name.trim();
    const matched = dentalProcedures.find(
      (p) => p.name.toLowerCase() === nameTrimmed.toLowerCase()
    );
    const effectivePrice = price.trim() ? price : (matched ? String(matched.price) : '');
    const priceNum = Number(effectivePrice);
    if (!nameTrimmed || !effectivePrice.trim() || !Number.isFinite(priceNum) || priceNum < 0) return;
    const qtyNum = Number(selectedTreatmentQty) || 1;

    const newItem: TreatmentItem = {
      id: Date.now(),
      description: nameTrimmed,
      quantity: qtyNum,
      unitPrice: priceNum,
      total: Math.round(priceNum * qtyNum * 100) / 100,
      date: selectedTreatmentDate || defaultDate,
      surgeon: procedureEntry.surgeon?.trim() || undefined,
    };

    setTreatmentItems((previous) => [...previous, newItem]);
    saveProcedureToCatalog(nameTrimmed, priceNum);
    savePair(PROCEDURE_PAIR_KEY, nameTrimmed, { price: String(priceNum), quantity: String(qtyNum), date: selectedTreatmentDate || defaultDate });

    setProcedureEntry({ name: '', price: '', quantity: 1, date: '' });
    priceAutoFilledRef.current = false;
    setShowSuggestions(false);
    setHighlightedIdx(-1);
    setTimeout(() => nameInputRef.current?.focus(), 10);
  };

  return (
    <div className="space-y-5">
      {/* Registration / Consultation Fee Checkbox */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 md:flex-row md:items-center md:justify-between text-sm">
        <div className="flex items-start gap-3">
          <input
            type="checkbox"
            aria-label="Add consultation fee"
            checked={applyConsultationCharge}
            onChange={(e) => {
              const checked = e.target.checked;
              setApplyConsultationCharge(checked);
              if (checked && (!consultationCharge || consultationCharge === 0)) {
                setConsultationCharge(isNewPatient ? 400 : 200);
              }
            }}
            className="mt-1 h-5 w-5 shrink-0 accent-emerald-600 cursor-pointer"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-semibold text-slate-800">
                Add Consultation Fee
              </span>
              {setRepeatPatient && (
                <div className="inline-flex rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRepeatPatient(false);
                    }}
                    className={`px-3 py-1.5 rounded-md text-sm font-semibold transition cursor-pointer ${isNewPatient
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    1st Visit
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRepeatPatient(true);
                    }}
                    className={`px-3 py-1.5 rounded-md text-sm font-semibold transition cursor-pointer ${!isNewPatient
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    Repeat Patient
                  </button>
                </div>
              )}
            </div>
            <p className="text-sm text-slate-500 mt-1">
              This amount is saved with the prescription and carried into the billing queue.
            </p>
          </div>
        </div>

        {applyConsultationCharge && (
          <div className="flex items-center gap-2">
            <label htmlFor="consultation-charge" className="font-semibold text-slate-600">Charge (₹)</label>
            <input
              id="consultation-charge"
              type="number"
              min="0"
              value={consultationCharge || ''}
              onChange={(e) => setConsultationCharge(Math.max(0, parseFloat(e.target.value) || 0))}
              className="h-11 w-28 rounded-lg border border-slate-300 px-3 text-base font-semibold text-slate-900 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 outline-none"
            />
          </div>
        )}
      </div>

      {/* Procedure Entry Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
        <div className="relative lg:col-span-3">
          <label className="block text-sm font-semibold text-slate-700 mb-1.5">
            Treatment / Procedure Name
          </label>
          <input
            ref={nameInputRef}
            type="text"
            value={selectedTreatmentName}
            onFocus={() => {
              setShowSuggestions(true);
              setHighlightedIdx(-1);
            }}
            onChange={(e) => {
              const val = e.target.value;
              setSelectedTreatmentName(val);
              setShowSuggestions(true);
              setHighlightedIdx(-1);
              const matched = dentalProcedures.find(
                (p) => p.name.toLowerCase() === val.trim().toLowerCase()
              );
              const pair = getSavedPair<ProcedurePair>(PROCEDURE_PAIR_KEY, val);
              if ((pair || matched) && (!selectedTreatmentPrice.trim() || priceAutoFilledRef.current)) {
                setSelectedTreatmentPrice(pair?.price ?? String(matched?.price ?? ''));
                if (pair?.quantity) setSelectedTreatmentQty(Math.max(1, Number(pair.quantity) || 1));
                if (pair?.date) setSelectedTreatmentDate(pair.date);
                priceAutoFilledRef.current = true;
              } else if (!val.trim() && priceAutoFilledRef.current) {
                setSelectedTreatmentPrice('');
                priceAutoFilledRef.current = false;
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (showSuggestions && highlightedIdx >= 0 && procedureSuggestions[highlightedIdx]) {
                  handleSelectSuggestion(procedureSuggestions[highlightedIdx]);
                } else {
                  handleAddTreatment();
                }
                return;
              }
              if (showSuggestions && procedureSuggestions.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setHighlightedIdx((prev) => (prev < procedureSuggestions.length - 1 ? prev + 1 : 0));
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setHighlightedIdx((prev) => (prev > 0 ? prev - 1 : procedureSuggestions.length - 1));
                  return;
                }
                if (e.key === 'Escape') {
                  setShowSuggestions(false);
                  setHighlightedIdx(-1);
                  return;
                }
              }
            }}
            placeholder="Type or select a procedure"
            className="h-12 w-full min-w-0 px-3 border border-slate-300 rounded-lg text-base text-slate-800 bg-white outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
          />
          {showSuggestions && procedureSuggestions.length > 0 && (
            <div
              ref={suggestionsBoxRef}
              className="absolute left-0 top-full mt-2 w-full min-w-[280px] bg-white border border-slate-200 rounded-xl shadow-2xl z-[9999] overflow-hidden"
            >
              <div className="p-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-semibold">
                <span className="flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-emerald-600" />
                  Saved Procedures
                </span>
                <span className="text-[10px] text-slate-400">↑↓ to navigate • Enter to pick</span>
              </div>
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                {procedureSuggestions.map((proc, idx) => (
                  <div
                    key={proc.id}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectSuggestion(proc);
                    }}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    className={`px-3 py-2 text-xs cursor-pointer flex items-center justify-between gap-2 transition ${
                      idx === highlightedIdx
                        ? 'bg-emerald-50 text-emerald-950 font-bold'
                        : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span className="truncate">{proc.name}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-emerald-700">₹{proc.price}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-2">
          <label className="block text-sm font-semibold text-slate-700 mb-1.5">Charge (₹)</label>
          <input
            ref={priceInputRef}
            type="number"
            min="0"
            value={selectedTreatmentPrice}
            onChange={(e) => {
              priceAutoFilledRef.current = false;
              setSelectedTreatmentPrice(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddTreatment();
              }
            }}
            placeholder="0"
            className="h-12 w-full min-w-0 px-3 border border-slate-300 rounded-lg text-base text-slate-800 bg-white outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
          />
        </div>

        <div className="lg:col-span-2">
          <label className="block text-sm font-semibold text-slate-700 mb-1.5">Qty</label>
          <input
            type="number"
            min="1"
            value={selectedTreatmentQty}
            onChange={(e) => setSelectedTreatmentQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
            className="h-12 w-full min-w-0 px-3 border border-slate-300 rounded-lg text-base text-slate-800 bg-white outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
          />
        </div>

        <div className="lg:col-span-2">
          <label className="block text-sm font-semibold text-slate-700 mb-1.5">Date</label>
          <input
            type="date"
            value={selectedTreatmentDate || defaultDate}
            onChange={(e) => setSelectedTreatmentDate(e.target.value)}
            className="h-12 w-full min-w-0 px-3 border border-slate-300 rounded-lg text-base text-slate-800 bg-white outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 cursor-pointer"
          />
        </div>

        <label className="block text-sm font-semibold text-slate-700 lg:col-span-2">
          Surgeon / Doctor <span className="font-normal text-slate-500">(optional)</span>
          <input
            type="text"
            value={procedureEntry.surgeon ?? ''}
            onChange={(event) => {
              const surgeon = event.target.value;
              setProcedureEntry((previous) => ({ ...previous, surgeon }));
            }}
            className="mt-1.5 h-12 w-full min-w-0 rounded-lg border border-slate-300 px-3 font-normal text-slate-800 outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
          />
        </label>
        <div className="lg:col-span-1">
          <button
            type="button"
            onClick={() => handleAddTreatment()}
            disabled={!selectedTreatmentName.trim() || !selectedTreatmentPrice.trim() || !Number.isFinite(Number(selectedTreatmentPrice)) || Number(selectedTreatmentPrice) < 0}
            className="h-12 w-full px-3 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg font-semibold text-sm cursor-pointer transition"
          >
            + Add
          </button>
        </div>
      </div>

      {/* Treatment Items Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h4 className="text-sm font-semibold text-slate-800">Procedures added</h4>
          <span className="text-sm text-slate-500">{treatmentItems.length} {treatmentItems.length === 1 ? 'procedure' : 'procedures'}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">Treatment</th>
                <th scope="col" className="px-4 py-3 text-right">Charge</th>
                <th scope="col" className="px-4 py-3 text-center">Qty</th>
                <th scope="col" className="px-4 py-3">Date</th>
                <th scope="col" className="px-4 py-3 text-right">Total</th>
                <th scope="col" className="px-4 py-3"><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {treatmentItems.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No procedures added yet.</td></tr>
              )}
              {treatmentItems.map((item, index) => (
                <tr key={item.id || index} className="hover:bg-slate-50/70">
                  <td className="px-4 py-4 font-semibold text-slate-800">
                    {item.description}
                    {item.surgeon && <div className="mt-0.5 text-xs font-normal text-slate-600">{item.surgeon}</div>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-1">
                      <span className="text-slate-400">₹</span>
                      <input
                        type="number"
                        min="0"
                        aria-label={`Charge for ${item.description}`}
                        value={item.unitPrice}
                        onChange={(e) => {
                          const parsed = parseFloat(e.target.value);
                          const nextPrice = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
                          setTreatmentItems((prev) =>
                            prev.map((row, i) =>
                              i === index
                                ? { ...row, unitPrice: nextPrice, total: Math.round(nextPrice * row.quantity * 100) / 100 }
                                : row
                            )
                          );
                        }}
                        onBlur={(e) => {
                          const parsed = parseFloat(e.target.value);
                          const nextPrice = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
                          saveProcedureToCatalog(item.description, nextPrice);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            e.currentTarget.blur();
                          }
                        }}
                        className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5 text-right text-sm font-medium tabular-nums text-slate-800 outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                  </td>
                  <td className="px-4 py-4 text-center tabular-nums text-slate-700">{item.quantity}</td>
                  <td className="px-4 py-4 text-slate-500">{item.date || defaultDate}</td>
                  <td className="px-4 py-4 text-right font-semibold tabular-nums text-slate-900">₹{item.total}</td>
                  <td className="px-4 py-4 text-right">
                    <button
                      type="button"
                      onClick={() => setTreatmentItems((prev) => prev.filter((_, i) => i !== index))}
                      aria-label={`Remove ${item.description}`}
                      className="rounded-md px-2 py-1 text-sm font-medium text-rose-600 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
