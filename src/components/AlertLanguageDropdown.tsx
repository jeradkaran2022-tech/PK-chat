import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Globe, Search, X } from 'lucide-react';
import {
  DISASTER_ALERT_LANGUAGES,
  DisasterAlertLanguageCode,
  getDisasterAlertLanguageMeta,
} from '../lib/messengerDisasterAlerts';

export interface AlertLanguageDropdownProps {
  selectedCode: DisasterAlertLanguageCode;
  onSelect: (code: DisasterAlertLanguageCode) => void;
  variant?: 'header' | 'bubble';
  ariaLabel?: string;
}

export function AlertLanguageDropdown({
  selectedCode,
  onSelect,
  variant = 'header',
  ariaLabel = 'Select alert language',
}: AlertLanguageDropdownProps) {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const activeMeta = useMemo(
    () => getDisasterAlertLanguageMeta(selectedCode),
    [selectedCode]
  );

  const filteredLanguages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return DISASTER_ALERT_LANGUAGES;
    return DISASTER_ALERT_LANGUAGES.filter(
      (lang) =>
        lang.name.toLowerCase().includes(q) ||
        lang.nativeName.toLowerCase().includes(q) ||
        lang.code.toLowerCase().includes(q) ||
        lang.region.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const positionMenu = useCallback(() => {
    const triggerEl = triggerRef.current;
    const menuEl = menuRef.current;
    if (!triggerEl || !menuEl || typeof window === 'undefined') return;

    const rect = triggerEl.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const menuWidth = Math.min(272, viewportW - 16);
    const estimatedHeight = Math.min(menuEl.offsetHeight || 280, 290);

    // Align right edge with trigger button, clamped safely inside viewport
    let left = rect.right - menuWidth;
    if (left < 8) left = 8;
    if (left + menuWidth > viewportW - 8) left = Math.max(8, viewportW - menuWidth - 8);

    const spaceBelow = viewportH - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openAbove = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

    const top = openAbove
      ? Math.max(8, rect.top - estimatedHeight - 6)
      : Math.min(viewportH - estimatedHeight - 8, rect.bottom + 6);

    menuEl.style.left = `${Math.round(left)}px`;
    menuEl.style.top = `${Math.round(Math.max(8, top))}px`;
    menuEl.style.width = `${Math.round(menuWidth)}px`;
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    positionMenu();
  }, [open, positionMenu, filteredLanguages.length]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    const handleResize = () => {
      positionMenu();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, positionMenu]);

  const handleToggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setOpen((prev) => {
      const next = !prev;
      if (!next) setSearchQuery('');
      return next;
    });
  };

  const handleClose = () => {
    setOpen(false);
    setSearchQuery('');
  };

  const handlePick = (code: DisasterAlertLanguageCode) => {
    onSelect(code);
    handleClose();
  };

  const triggerClass =
    variant === 'header'
      ? 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/18 hover:bg-white/25 border border-white/25 text-[11px] font-bold text-white transition-colors max-w-[175px]'
      : 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-50/95 dark:bg-slate-800/85 hover:bg-sky-100 dark:hover:bg-slate-700 border border-[#7dd3fc] dark:border-slate-700 text-[10px] font-semibold text-[#000000] dark:text-sky-200 transition-colors';

  const shortBadgeCode = activeMeta.code.toUpperCase();

  const portalMenu =
    open && typeof document !== 'undefined'
      ? createPortal(
          <>
            {/* Transparent click-outside layer — never intercepts scroll inside the dropdown */}
            <div
              aria-hidden="true"
              onMouseDown={handleClose}
              onClick={handleClose}
              className="fixed inset-0 z-[9998] bg-transparent"
            />
            <div
              ref={menuRef}
              role="menu"
              aria-label={ariaLabel}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="fixed z-[9999] rounded-2xl bg-[#eef7ff]/98 dark:bg-[#182229]/98 backdrop-blur-2xl border border-[#7dd3fc] dark:border-slate-700 shadow-2xl text-[#000000] dark:text-slate-100 overflow-hidden"
            >
              {/* Search bar for 130+ languages */}
              <div className="p-2 border-b border-[#bae6fd]/90 dark:border-slate-700/80 bg-[#e0f2fe]/85 dark:bg-[#202c33]">
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-[#0369a1] dark:text-[#38bdf8] absolute left-2.5 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={`Search ${DISASTER_ALERT_LANGUAGES.length}+ languages...`}
                    aria-label="Search supported languages"
                    className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-white/95 dark:bg-[#111b21] border border-[#7dd3fc] dark:border-slate-700 text-[12px] text-[#000000] dark:text-white placeholder:text-[#000000]/55 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0284c7]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear language search"
                      className="absolute right-2 p-0.5 rounded-full text-[#000000]/70 dark:text-slate-300 hover:bg-sky-100 dark:hover:bg-slate-700"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Dedicated Smooth-Scrollable Container (max-height: 220px, overflow-y: auto, touch-action: pan-y) */}
              <div
                ref={listRef}
                onWheel={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onTouchMove={(e) => e.stopPropagation()}
                className="max-h-[220px] overflow-y-auto overscroll-contain touch-pan-y py-1"
              >
                {filteredLanguages.length === 0 ? (
                  <p className="px-3 py-4 text-center text-[11.5px] text-[#000000]/70 dark:text-slate-400">
                    No matching language found.
                  </p>
                ) : (
                  filteredLanguages.map((lang) => {
                    const isSelected = lang.code.toLowerCase() === activeMeta.code.toLowerCase();
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isSelected}
                        onClick={() => handlePick(lang.code)}
                        className={`w-full px-3 py-2 text-left text-[12px] flex items-center justify-between gap-2 transition-colors ${
                          isSelected
                            ? 'bg-[#cce8ff]/95 dark:bg-sky-950/75 font-bold text-[#0369a1] dark:text-[#38bdf8]'
                            : 'text-[#000000] dark:text-slate-100 hover:bg-[#dff1ff]/90 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate leading-tight">{lang.name}</p>
                          {lang.nativeName &&
                            lang.nativeName.toLowerCase() !== lang.name.toLowerCase() && (
                              <p className="text-[10.5px] text-[#000000]/70 dark:text-slate-400 truncate leading-tight mt-0.5">
                                {lang.nativeName}
                              </p>
                            )}
                        </div>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 shrink-0 text-[#0284c7] dark:text-[#38bdf8]" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </>,
          document.body
        )
      : null;

  return (
    <div className="relative inline-flex shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={triggerClass}
      >
        {variant === 'header' ? (
          <>
            <Globe className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{activeMeta.name}</span>
            <ChevronDown
              className={`w-3 h-3 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </>
        ) : (
          <>
            <Globe className="w-3 h-3 text-[#0284c7] dark:text-[#38bdf8] shrink-0" />
            <span>{shortBadgeCode}</span>
          </>
        )}
      </button>
      {portalMenu}
    </div>
  );
}

export default AlertLanguageDropdown;
