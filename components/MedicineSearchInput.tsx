'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Search, X } from 'lucide-react';
import MedicineGridPopup from './prescription/MedicineGridPopup';
import { Medicine } from '@/services/medicine';
import {
  compareMedicineMatch,
  matchesMedicineSearch,
  parseMedicineCodeAndName,
} from '@/lib/medicineSearch';
import { getRecentMedicineNames } from '@/lib/clinicSettings';

interface MedicineSearchInputProps {
  value: string;
  onChangeName: (name: string) => void;
  onSelectMedicine: (medicine: Medicine) => void;
  options: Medicine[];
  placeholder?: string;
  className?: string;
  index: number;
  onAddCustom?: (name: string) => void;
  autoFocus?: boolean;
  inlineGrid?: boolean;
}

export default function MedicineSearchInput({
  value,
  onChangeName,
  onSelectMedicine,
  options,
  placeholder = 'Search medicine, generic name, or code...',
  className = '',
  onAddCustom,
  autoFocus,
  inlineGrid = false,
}: MedicineSearchInputProps) {
  const [searchTerm, setSearchTerm] = useState(value || '');
  const [debouncedQuery, setDebouncedQuery] = useState(value || '');
  const [isOpen, setIsOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  // Sync internal searchTerm if parent updates value from outside
  useEffect(() => {
    setSearchTerm(value || '');
  }, [value]);

  // Debounce the search query (180ms)
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQuery(searchTerm);
    }, 180);

    return () => {
      clearTimeout(handler);
    };
  }, [searchTerm]);

  // Detect whether to open dropdown upwards if near bottom of viewport
  useEffect(() => {
    if (!inlineGrid && isOpen && containerRef.current && typeof window !== 'undefined') {
      const rect = containerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      if (spaceBelow < 260 && rect.top > 260) {
        setOpenUpward(true);
      } else {
        setOpenUpward(false);
      }
    }
  }, [isOpen, debouncedQuery, inlineGrid]);

  // Filter active options, putting recently prescribed medicines on top when idle
  const recentRankMap = useMemo(() => {
    const map = new Map<string, number>();
    getRecentMedicineNames().forEach((name, idx) => {
      map.set(name.trim().toLowerCase(), idx);
    });
    return map;
  }, [isOpen, options]);

  const filteredOptions = useMemo(() => {
    const activeOptions = options.filter((med) => med.is_active !== false);
    const query = debouncedQuery.trim().toLowerCase();
    const rankOf = (med: Medicine) => {
      const { displayName } = parseMedicineCodeAndName(med.name, med.search_code);
      const byDisplay = recentRankMap.get((displayName || med.name).trim().toLowerCase());
      if (byDisplay !== undefined) return byDisplay;
      const byRaw = recentRankMap.get(med.name.trim().toLowerCase());
      return byRaw !== undefined ? byRaw : Number.MAX_SAFE_INTEGER;
    };

    if (!query) {
      return [...activeOptions]
        .sort((a, b) => rankOf(a) - rankOf(b))
        .slice(0, 10);
    }

    return activeOptions
      .filter((med) => matchesMedicineSearch(med, query))
      .sort((a, b) => {
        const cmp = compareMedicineMatch(a, b, query);
        return cmp !== 0 ? cmp : rankOf(a) - rankOf(b);
      })
      .slice(0, 12);
  }, [debouncedQuery, options, recentRankMap]);

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [filteredOptions]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node) && !resultsRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearchTerm(val);
    onChangeName(val);
    setIsOpen(true);
  };

  const handleSelect = (medicine: Medicine) => {
    const { searchCode, displayName } = parseMedicineCodeAndName(medicine.name, medicine.search_code);
    const cleanName = displayName || medicine.name;
    setSearchTerm(cleanName);
    onChangeName(cleanName);
    onSelectMedicine({
      ...medicine,
      name: cleanName,
      search_code: searchCode || medicine.search_code,
    });
    setIsOpen(false);
  };

  const handleClear = () => {
    setSearchTerm('');
    onChangeName('');
    setIsOpen(false);
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && onAddCustom) {
      e.preventDefault();
      if (e.nativeEvent.isComposing) return;
      const name = searchTerm.trim();
      const highlighted = isOpen && searchTerm === debouncedQuery ? filteredOptions[highlightedIndex] : undefined;
      const exact = name ? options.find((medicine) => medicine.name.trim().toLowerCase() === name.toLowerCase()) : undefined;
      const choice = highlighted ?? exact;
      if (choice) handleSelect(choice);
      else if (name && !options.some((medicine) => matchesMedicineSearch(medicine, name.toLowerCase()))) onAddCustom(name);
      else if (name) setIsOpen(true);
      return;
    }
    if (!isOpen) {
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
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
        handleSelect(filteredOptions[highlightedIndex]);
      } else {
        setIsOpen(false);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const results = <div ref={resultsRef} className="divide-y divide-slate-100"
    onMouseDown={inlineGrid ? (event) => event.preventDefault() : undefined}>
    {filteredOptions.length > 0 ? (
      <div>
        {filteredOptions.map((med, optIdx) => {
          const { searchCode, displayName } = parseMedicineCodeAndName(med.name, med.search_code);
          const shownName = displayName || med.name;
          const isSelected =
            highlightedIndex === optIdx ||
            shownName.toLowerCase() === searchTerm.trim().toLowerCase();
          return (
            <div
              key={med.id || `${med.name}-${optIdx}`}
              onMouseDown={(e) => {
                e.preventDefault();
                handleSelect(med);
              }}
              onMouseEnter={() => setHighlightedIndex(optIdx)}
              className={`px-3 py-2 cursor-pointer transition text-left ${
                isSelected
                  ? 'bg-emerald-50 text-emerald-900'
                  : 'hover:bg-gray-50 text-gray-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {searchCode && (
                    <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-mono text-[10px] font-bold">
                      {searchCode}
                    </span>
                  )}
                  <span className="font-semibold text-base text-gray-900 truncate">
                    {shownName}
                  </span>
                  {(recentRankMap.has(shownName.toLowerCase()) ||
                    recentRankMap.has(med.name.trim().toLowerCase())) && (
                    <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                      Recent
                    </span>
                  )}
                </div>
                {med.company && (
                  <span className="text-xs text-gray-400 font-normal shrink-0">
                    {med.company}
                  </span>
                )}
              </div>

              {med.composition && (
                <div className="text-xs text-emerald-800/90 font-medium truncate mt-0.5">
                  Generic: {med.composition}
                </div>
              )}
            </div>
          );
        })}
      </div>
    ) : (
      <div className="px-3 py-2.5 text-sm text-gray-500 text-center">
        No registered medicine matching &quot;{searchTerm}&quot; (custom name will be used)
      </div>
    )}
  </div>;

  return (
    <div ref={containerRef} className={`relative ${className}`} style={inlineGrid ? undefined : { zIndex: isOpen ? 99 : 1 }}>
      <div className="relative flex items-center">
        <div className="absolute left-3 text-gray-400 pointer-events-none">
          <Search size={15} />
        </div>

        <input
          ref={inputRef}
          type="text"
          value={searchTerm}
          onChange={handleInputChange}
          onFocus={() => setIsOpen(true)}
          onBlur={inlineGrid ? (event) => {
            if (!resultsRef.current?.contains(event.relatedTarget)) setIsOpen(false);
          } : undefined}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          autoFocus={autoFocus}
          aria-label={placeholder}
          className={inlineGrid
            ? "w-full min-h-9 bg-transparent py-1.5 pl-9 pr-8 text-sm text-slate-900 outline-none placeholder:text-slate-500"
            : "w-full pl-9 pr-8 p-2.5 border border-gray-300 rounded-lg text-base text-gray-900 bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition placeholder:text-gray-400"}
        />

        {searchTerm && (
          <button
            type="button"
            onClick={handleClear}
            className="absolute right-2.5 p-0.5 text-gray-400 hover:text-gray-600 rounded transition"
            title="Clear"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* Clean & Simple Search Dropdown */}
      {isOpen && (inlineGrid ? (
        <MedicineGridPopup anchor={inputRef}>{results}</MedicineGridPopup>
      ) : (
        <div
          className={`absolute left-0 w-full max-w-lg bg-white border border-slate-300 rounded-xl shadow-2xl max-h-72 overflow-y-auto divide-y divide-slate-100 z-[100] ${
            openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
        >
          {results}
        </div>
      ))}
    </div>
  );
}
