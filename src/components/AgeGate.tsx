"use client";

import { useState } from "react";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const CURRENT_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: CURRENT_YEAR - 1900 + 1 }, (_, i) => CURRENT_YEAR - i);
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

function isAdult(day: number, month: number, year: number): boolean {
  const now = new Date();
  let age = now.getFullYear() - year;
  const m = now.getMonth() + 1;
  const d = now.getDate();
  if (m < month || (m === month && d < day)) age -= 1;
  return age >= 18;
}

export default function AgeGate({ onVerified }: { onVerified: () => void }) {
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const [error, setError] = useState(false);

  const submit = () => {
    const d = Number(day);
    const m = Number(month);
    const y = Number(year);
    if (!d || !m || !y || !isAdult(d, m, y)) {
      setError(true);
      return;
    }
    localStorage.setItem("ss_age_ok", "1");
    document.cookie = "ss_age=1; path=/; max-age=31536000; samesite=lax";
    onVerified();
  };

  const selectCls =
    "w-full rounded-xl bg-white/5 px-3 py-2.5 text-sm outline-none focus:bg-white/10 [&>option]:bg-[#14171c]";

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm">
      <div className="glass w-full max-w-xs rounded-3xl p-6">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-xl font-bold">
          18+
        </div>
        <h2 className="text-center text-base font-semibold">Adults only</h2>
        <p className="mt-1.5 text-center text-xs leading-relaxed text-white/50">
          skill swap is strictly for people 18 and older. Enter your
          birthdate to continue.
        </p>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <select value={day} onChange={(e) => setDay(e.target.value)} className={selectCls} aria-label="Day">
            <option value="">Day</option>
            {DAYS.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
          <select value={month} onChange={(e) => setMonth(e.target.value)} className={selectCls} aria-label="Month">
            <option value="">Month</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m.slice(0, 3)}</option>
            ))}
          </select>
          <select value={year} onChange={(e) => setYear(e.target.value)} className={selectCls} aria-label="Year">
            <option value="">Year</option>
            {YEARS.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>

        {error && (
          <p className="mt-3 text-center text-xs text-red-400">
            You must be 18 or older to use this app.
          </p>
        )}

        <button
          onClick={submit}
          disabled={!day || !month || !year}
          className="mt-4 w-full rounded-full bg-white py-2.5 text-sm font-semibold text-black transition hover:bg-white/90 disabled:opacity-40"
        >
          Continue
        </button>
      </div>
    </div>
  );
}
