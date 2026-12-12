import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Building2, ChevronDown, Search, Check, X, Plus } from 'lucide-react';

interface SearchableDepartmentSelectProps {
  options: string[];
  value: string;
  onChange: (value: string) => void;
  allowAll?: boolean;
  allLabel?: string;
  counts?: Record<string, number>;
  totalCount?: number;
  allowAdd?: boolean;
  onAddNew?: (dept: string) => void;
  placeholder?: string;
  className?: string;
}

export const SearchableDepartmentSelect: React.FC<SearchableDepartmentSelectProps> = ({
  options,
  value,
  onChange,
  allowAll = false,
  allLabel = 'Semua Departemen',
  counts,
  totalCount,
  allowAdd = false,
  onAddNew,
  placeholder = 'Cari atau pilih departemen...',
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.setTimeout(() => searchInputRef.current?.focus(), 20);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const uniqueOptions = useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    options.forEach((opt) => {
      const trimmed = (opt || '').trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(trimmed);
      }
    });
    if (value && value !== 'ALL' && !seen.has(value.toLowerCase())) {
      result.unshift(value);
    }
    return result;
  }, [options, value]);

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return uniqueOptions;
    return uniqueOptions.filter((opt) => opt.toLowerCase().includes(q));
  }, [uniqueOptions, search]);

  const exactMatchExists = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return uniqueOptions.some((opt) => opt.toLowerCase() === q);
  }, [uniqueOptions, search]);

  const displayLabel =
    allowAll && value === 'ALL' ? allLabel : value || placeholder;

  const handleSelect = (nextVal: string) => {
    onChange(nextVal);
    setIsOpen(false);
    setSearch('');
  };

  const handleAddInline = () => {
    const trimmed = search.trim();
    if (!trimmed) return;
    onAddNew?.(trimmed);
    onChange(trimmed);
    setIsOpen(false);
    setSearch('');
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
          className={`w-full flex items-center justify-between gap-2 text-xs py-2 px-3 rounded-lg border transition text-left cursor-pointer ${
            isOpen
              ? 'bg-white dark:bg-slate-800 border-indigo-500 ring-2 ring-indigo-500/20 text-slate-900 dark:text-white'
              : allowAll && value !== 'ALL'
              ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200 font-semibold'
              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0 flex-1">
            <Building2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span className="truncate font-semibold">{displayLabel}</span>
            {counts && value !== 'ALL' && typeof counts[value] === 'number' && (
              <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-100 dark:bg-indigo-900/70 text-indigo-700 dark:text-indigo-200 font-bold shrink-0">
                {counts[value]}
              </span>
            )}
          </span>

          <span className="flex items-center gap-1 shrink-0">
            {allowAll && value !== 'ALL' && (
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelect('ALL');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation();
                    handleSelect('ALL');
                  }
                }}
                title="Reset ke semua departemen"
                className="p-0.5 rounded hover:bg-indigo-200/70 dark:hover:bg-indigo-800 text-indigo-600 dark:text-indigo-300"
              >
                <X className="w-3.5 h-3.5" />
              </span>
            )}
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                isOpen ? 'rotate-180 text-indigo-500' : ''
              }`}
            />
          </span>
        </button>
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 mt-1.5 z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl overflow-hidden min-w-[230px]">
          {/* Search Bar inside dropdown */}
          <div className="p-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/70">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama departemen..."
                className="w-full text-xs pl-8 pr-7 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Options List */}
          <div className="max-h-56 overflow-y-auto p-1.5 space-y-0.5">
            {allowAll && (!search.trim() || allLabel.toLowerCase().includes(search.trim().toLowerCase())) && (
              <button
                type="button"
                onClick={() => handleSelect('ALL')}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs transition text-left cursor-pointer ${
                  value === 'ALL'
                    ? 'bg-indigo-600 text-white font-bold'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium'
                }`}
              >
                <span className="truncate">{allLabel}</span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {typeof totalCount === 'number' && (
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded font-bold ${
                        value === 'ALL'
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {totalCount}
                    </span>
                  )}
                  {value === 'ALL' && <Check className="w-3.5 h-3.5" />}
                </span>
              </button>
            )}

            {filteredOptions.length === 0 ? (
              <div className="py-3 px-2 text-center text-[11px] text-slate-400">
                Departemen "{search}" tidak ditemukan.
              </div>
            ) : (
              filteredOptions.map((dept) => {
                const isSelected = value === dept;
                const count = counts?.[dept];
                return (
                  <button
                    key={dept}
                    type="button"
                    onClick={() => handleSelect(dept)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs transition text-left cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-600 text-white font-bold'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-slate-800 font-medium'
                    }`}
                  >
                    <span className="truncate">{dept}</span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {typeof count === 'number' && (
                        <span
                          className={`text-[10px] px-1.5 py-0.2 rounded font-bold ${
                            isSelected
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {count} org
                        </span>
                      )}
                      {isSelected && <Check className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                );
              })
            )}

            {allowAdd && onAddNew && search.trim() && !exactMatchExists && (
              <button
                type="button"
                onClick={handleAddInline}
                className="w-full flex items-center gap-1.5 px-2.5 py-2 mt-1 rounded-lg text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Tambah Divisi "{search.trim()}"</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
