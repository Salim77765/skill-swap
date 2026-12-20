export type ThemeId = "brutal" | "spatial" | "mono" | "terminal" | "neumorph";

export interface Theme {
  id: ThemeId;
  label: string;
  hint: string;
  swatch: string; // css background for the picker dot
}

export const THEMES: Theme[] = [
  {
    id: "neumorph",
    label: "Neumorph",
    hint: "soft extruded",
    swatch: "linear-gradient(135deg,#e0e5ec 60%,#a5b4fc 60%)",
  },
  {
    id: "spatial",
    label: "Spatial",
    hint: "dark glass depth",
    swatch: "linear-gradient(135deg,#0a0e1a 60%,#38bdf8 60%)",
  },
  {
    id: "brutal",
    label: "Brutal",
    hint: "neubrutalist paper",
    swatch: "linear-gradient(135deg,#ffd23f 50%,#fff9ea 50%)",
  },
  {
    id: "mono",
    label: "Mono",
    hint: "minimal grayscale",
    swatch: "linear-gradient(135deg,#ffffff 60%,#141414 60%)",
  },
  {
    id: "terminal",
    label: "Terminal",
    hint: "phosphor crt",
    swatch: "linear-gradient(135deg,#031007 60%,#22ff88 60%)",
  },
];

const STORAGE_KEY = "ss_theme";

export function getTheme(): ThemeId {
  if (typeof document === "undefined") return "neumorph";
  const t = document.documentElement.dataset.theme;
  return THEMES.some((th) => th.id === t) ? (t as ThemeId) : "neumorph";
}

export function savedTheme(): ThemeId {
  try {
    const t = localStorage.getItem(STORAGE_KEY);
    return THEMES.some((th) => th.id === t) ? (t as ThemeId) : "neumorph";
  } catch {
    return "neumorph";
  }
}

export function applyTheme(id: ThemeId) {
  document.documentElement.dataset.theme = id;
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {}
}
