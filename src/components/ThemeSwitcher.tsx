"use client";

import { useEffect, useRef, useState } from "react";
import { THEMES, applyTheme, savedTheme, type ThemeId } from "@/lib/themes";

export default function ThemeSwitcher() {
  const [theme, setTheme] = useState<ThemeId>(() => savedTheme());
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const pick = (id: ThemeId) => {
    setTheme(id);
    applyTheme(id);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="pointer-events-auto relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="brutal brutal-btn-dark pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full transition hover:opacity-85"
        aria-label="Change theme"
        aria-expanded={open}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M7 1.5a5.5 5.5 0 0 1 0 11M7 1.5a5.5 5.5 0 0 0 0 11M1.5 7h11" stroke="currentColor" strokeWidth="1.1" />
        </svg>
      </button>
      {open && (
        <div className="brutal absolute right-0 top-12 z-30 w-44 rounded-2xl p-1.5">
          {THEMES.map((t) => (
            <button
              key={t.id}
              onClick={() => pick(t.id)}
              className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                theme === t.id ? "bg-stone-200" : "hover:bg-stone-100"
              }`}
            >
              <span
                className="h-4 w-4 shrink-0 rounded-full border border-stone-400"
                style={{ background: t.swatch }}
              />
              <span className="min-w-0">
                <span className="block text-xs font-semibold leading-tight">{t.label}</span>
                <span className="block truncate text-[10px] text-stone-500">{t.hint}</span>
              </span>
              {theme === t.id && (
                <svg className="ml-auto shrink-0" width="11" height="11" viewBox="0 0 12 12" fill="none">
                  <path d="M2 6.5L4.8 9 10 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
