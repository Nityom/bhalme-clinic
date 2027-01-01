'use client';

import { normalizePatientReference } from "@/convex/patientReference";
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Search, Phone, User, X, CheckCircle2 } from 'lucide-react';
import { Patient } from '@/types/patient';
import { PatientSearchIndex } from '@/lib/patientSearchIndex';
import { searchPatients } from '@/services/patients';
import { formatDate } from '@/lib/utils';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';

interface PatientSearchInputProps {
  value: string;
  searchType: 'name' | 'phone';
  onChange: (val: string) => void;
  onSelectPatient: (patient: Patient) => void;
  patients?: Patient[];
  useServerSearch?: boolean;
  placeholder?: string;
  className?: string;
  required?: boolean;
  inputClassName?: string;
}

export default function PatientSearchInput({
  value,
  searchType,
  onChange,
  onSelectPatient,
  patients = [],
  useServerSearch = false,
  placeholder = searchType === 'phone' ? 'e.g. 9876543210' : 'Enter full name or Patient ID (UHID)...',
  className = '',
  required = false,
  inputClassName = '',
}: PatientSearchInputProps) {
  const [searchTerm, setSearchTerm] = useState(value || '');
  const [debouncedQuery, setDebouncedQuery] = useState(value || '');
  const [serverResults, setServerResults] = useState<Patient[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Sync internal searchTerm when parent updates value
  useEffect(() => {
    setSearchTerm(value || '');
  }, [value]);

  // Debounce input (200ms for server search, 160ms for local index)
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQuery(searchTerm);
    }, useServerSearch ? 200 : 160);

    return () => {
      clearTimeout(handler);
    };
  }, [searchTerm, useServerSearch]);

  // Build in-memory Hash + B+ Tree index when local `patients` list is supplied
  const localIndex = useMemo(() => {
    if (!patients || patients.length === 0) return null;
    return new PatientSearchIndex(patients);
  }, [patients]);

  // Server-backed B+ Tree / SearchIndex lookup when `useServerSearch` is enabled
  useEffect(() => {
    if (!useServerSearch) return;
    const trimmed = debouncedQuery.trim();
    const minLen = searchType === 'phone' ? 3 : 2;
    if (trimmed.length < minLen) {
      setServerResults([]);
      return;
    }

    let cancelled = false;
    searchPatients(trimmed, 8, true)
      .then((res) => {
        if (!cancelled) setServerResults(res || []);
      })
      .catch(() => {
        if (!cancelled) setServerResults([]);
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, useServerSearch, searchType]);

  // Search the patient index after typing pauses, including patients not in the
  // local list (e.g., PatientRegistrationForm inside PatientManagementModal).
  const digitsOnly = debouncedQuery.trim().replace(/\D/g, '');
  const queryReady = !useServerSearch && isOpen && (debouncedQuery.trim().length >= 2 || (searchType === 'name' && digitsOnly.length >= 1)) && debouncedQuery === searchTerm;
  const remotePatients = useQuery(api.patients.search, queryReady ? { searchTerm: debouncedQuery.trim(), limit: 20 } : 'skip');

  // Filter options using Hash + B+ Tree index or server results
  const filteredOptions = useMemo(() => {
    const query = debouncedQuery.trim().toLowerCase();
    if (!query || query.length < 1) {
      return [];
    }

    let baseMatches: Patient[] = [];
    if (useServerSearch) {
      baseMatches = serverResults;
    } else {
      const remote: Patient[] = (remotePatients || []).map((pt) => ({
        ...pt,
        id: String(pt._id),
        age: Number(pt.age),
        reference_number: normalizePatientReference(pt.reference_number || ''),
      }));
      const localMatches = localIndex ? localIndex.search(query, { searchType, limit: 8 }) : [];
      const combined = new Map<string, Patient>();
      for (const pt of [...remote, ...localMatches]) {
        const key = pt.id || `${pt.reference_number || ''}:${pt.phone_number}:${pt.name}`;
        if (!combined.has(key)) combined.set(key, pt);
      }
      baseMatches = [...combined.values()];
    }

    return [...baseMatches]
      .sort((a, b) => {
        if (searchType === 'phone') {
          const aPhoneStarts = a.phone_number?.startsWith(query);
          const bPhoneStarts = b.phone_number?.startsWith(query);
          if (aPhoneStarts && !bPhoneStarts) return -1;
          if (!aPhoneStarts && bPhoneStarts) return 1;
        } else {
          const aRefMatch = (a.reference_number || '').toLowerCase().includes(query);
          const bRefMatch = (b.reference_number || '').toLowerCase().includes(query);
          if (aRefMatch && !bRefMatch) return -1;
          if (!aRefMatch && bRefMatch) return 1;
          const aNameStarts = a.name?.toLowerCase().startsWith(query);
          const bNameStarts = b.name?.toLowerCase().startsWith(query);
          if (aNameStarts && !bNameStarts) return -1;
          if (!aNameStarts && bNameStarts) return 1;
        }
        return (a.name || '').localeCompare(b.name || '');
      })
      .slice(0, 8);
  }, [debouncedQuery, localIndex, serverResults, useServerSearch, searchType, remotePatients]);

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [filteredOptions]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let val = e.target.value;
    if (searchType === 'phone') {
      val = val.replace(/\D/g, '').slice(0, 10);
    } else {
      val = val.replace(/(^|\s)\S/g, (character) => character.toUpperCase());
    }
    setSearchTerm(val);
    onChange(val);
    setIsOpen(true);
  };

  const handleSelect = (patient: Patient) => {
    setSearchTerm(searchType === 'phone' ? patient.phone_number : patient.name);
    onSelectPatient(patient);
    setIsOpen(false);
  };

  const handleClear = () => {
    setSearchTerm('');
    onChange('');
    setIsOpen(false);
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      return;
    }
    if (!isOpen || filteredOptions.length === 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        setIsOpen(true);
        e.preventDefault();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev < filteredOptions.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : filteredOptions.length - 1
      );
    } else if (e.key === 'Enter') {
      if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
        e.preventDefault();
        handleSelect(filteredOptions[highlightedIndex]);
      } else {
        setIsOpen(false);
      }
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`} style={{ zIndex: isOpen && filteredOptions.length > 0 ? 50 : 1 }}>
      <div className="relative flex items-center">
        {searchType === 'phone' ? (
          <div className="absolute left-3 text-slate-400 pointer-events-none">
            <Phone size={15} />
          </div>
        ) : (
          <div className="absolute left-3 text-slate-400 pointer-events-none">
            <User size={15} />
          </div>
        )}

        <input
          ref={inputRef}
          type={searchType === 'phone' ? 'tel' : 'text'}
          inputMode={searchType === 'phone' ? 'numeric' : undefined}
          maxLength={searchType === 'phone' ? 10 : undefined}
          pattern={searchType === 'phone' ? '[0-9]{10}' : undefined}
          required={required}
          value={searchTerm}
          onChange={handleInputChange}
          onFocus={() => {
            if (searchTerm.trim().length >= 1) {
              setIsOpen(true);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-expanded={isOpen && filteredOptions.length > 0}
          aria-autocomplete="list"
          aria-label={searchType === 'phone' ? 'Search patients by mobile number' : 'Search patients by name'}
          className={`w-full pl-9 pr-8 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition placeholder:text-slate-400 ${inputClassName}`}
        />

        {searchTerm && (
          <button
            type="button"
            onClick={handleClear}
            className="absolute right-2.5 p-0.5 text-slate-400 hover:text-slate-600 rounded transition"
            title="Clear"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {isOpen && queryReady && remotePatients === undefined && <span role="status" className="absolute right-9 top-1/2 -translate-y-1/2 text-xs text-slate-500">Searching…</span>}
      {/* Autocomplete Dropdown */}
      {isOpen && filteredOptions.length > 0 && (
        <div role="listbox" className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-64 overflow-y-auto divide-y divide-slate-100 z-50">
          <div className="px-3 py-1.5 bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">
            <span>Existing Patients ({filteredOptions.length})</span>
            <span className="text-[10px] text-emerald-600 lowercase font-normal">Click to auto-fill</span>
          </div>

          {filteredOptions.map((pt, idx) => {
            const isSelected = highlightedIndex === idx;
            const uhid = normalizePatientReference(pt.reference_number || '');

            return (
              <div
                key={pt.id || `${pt.phone_number}-${idx}`}
                role="option"
                aria-selected={isSelected}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelect(pt);
                }}
                onMouseEnter={() => setHighlightedIndex(idx)}
                className={`px-3 py-2.5 cursor-pointer transition text-left ${
                  isSelected ? 'bg-emerald-50 text-emerald-900' : 'hover:bg-slate-50 text-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                    <span>{pt.name}</span>
                    {uhid && (
                      <span className="px-1.5 py-0.5 bg-slate-100 text-slate-700 font-mono text-[10px] font-semibold rounded border border-slate-200">
                        {uhid}
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-mono font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                    {pt.phone_number}
                  </span>
                </div>

                <div className="flex items-center gap-2 mt-1 text-xs text-slate-500 flex-wrap">
                  <span>
                    {pt.age ? `${pt.age} Y` : '—'} • {pt.sex || '—'}
                  </span>
                  {pt.address && (
                    <>
                      <span>•</span>
                      <span className="truncate max-w-[150px]">{pt.address}</span>
                    </>
                  )}
                  {pt.last_visit_date && (
                    <>
                      <span>•</span>
                      <span className="text-[11px] font-semibold text-emerald-700">
                        Last visit: {formatDate(pt.last_visit_date)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
