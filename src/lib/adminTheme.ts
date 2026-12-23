/**
 * Command-center colours. Every colour on every page comes from one of these CSS variables,
 * so an admin can change any of them in Settings → Colours. Shared by the server (to print the
 * theme into each page) and the editor (live preview). Values are always #rrggbb.
 */
export type Token = { key: string; label: string; group: string; help?: string };

export const GROUPS = ["Brand", "Sidebar", "Page & text", "Status colours", "CRM & maps"] as const;

export const TOKENS: Token[] = [
  { key: "navy", group: "Brand", label: "Primary", help: "Main buttons, headings, selected tabs, links" },
  { key: "navy2", group: "Brand", label: "Primary – second shade", help: "Gradient on highlighted cards, login background" },
  { key: "navy-soft", group: "Brand", label: "Primary – light background", help: "Light tinted boxes and file buttons" },
  { key: "on-primary", group: "Brand", label: "Text on primary", help: "Text on primary buttons, toasts and dark cards" },
  { key: "on-primary-mut", group: "Brand", label: "Soft text on primary", help: "Small labels inside dark highlighted cards" },
  { key: "gold", group: "Brand", label: "Accent", help: "Gold buttons, highlights, numbers on dark cards" },
  { key: "goldt", group: "Brand", label: "Accent text", help: "Accent-coloured text on light backgrounds" },
  { key: "gold-soft", group: "Brand", label: "Accent – light background", help: "Totals rows, accent tags, focus glow" },
  { key: "on-gold", group: "Brand", label: "Text on accent", help: "Text on gold buttons" },

  { key: "side-bg", group: "Sidebar", label: "Background" },
  { key: "side-panel", group: "Sidebar", label: "Search box background", help: "“Jump to…” box" },
  { key: "side-txt", group: "Sidebar", label: "Menu links" },
  { key: "side-txt2", group: "Sidebar", label: "Search & buttons text" },
  { key: "side-strong", group: "Sidebar", label: "Bright text", help: "Company name, your name, hovered links" },
  { key: "side-mut", group: "Sidebar", label: "Faded text", help: "“Command center”, your role, shortcuts" },
  { key: "side-head", group: "Sidebar", label: "Group headings", help: "OPERATIONS, FINANCE…" },
  { key: "side-open", group: "Sidebar", label: "Open group heading" },
  { key: "side-line", group: "Sidebar", label: "Lines & borders" },
  { key: "side-line2", group: "Sidebar", label: "Borders on hover" },
  { key: "side-hover", group: "Sidebar", label: "Link hover background" },
  { key: "side-active-bg", group: "Sidebar", label: "Current page background", help: "The highlighted page you are on, and badges" },
  { key: "side-active-txt", group: "Sidebar", label: "Current page text" },

  { key: "bg", group: "Page & text", label: "Page background" },
  { key: "card", group: "Page & text", label: "Cards, forms & inputs" },
  { key: "soft", group: "Page & text", label: "Light grey areas", help: "Table group rows, kanban columns, hovered rows, chips" },
  { key: "soft2", group: "Page & text", label: "Very light areas", help: "Opening-balance rows, calendar headers, drop zones" },
  { key: "line", group: "Page & text", label: "Borders & dividers" },
  { key: "line2", group: "Page & text", label: "Stronger borders", help: "Dashed drop zones, inactive pins, empty states" },
  { key: "ink", group: "Page & text", label: "Main text" },
  { key: "txt", group: "Page & text", label: "Body text" },
  { key: "mut", group: "Page & text", label: "Muted text", help: "Hints, dates, table headers" },

  { key: "green", group: "Status colours", label: "Success / paid" },
  { key: "green-soft", group: "Status colours", label: "Success background" },
  { key: "amber", group: "Status colours", label: "Warning / due" },
  { key: "amber-soft", group: "Status colours", label: "Warning background" },
  { key: "red", group: "Status colours", label: "Danger / overdue" },
  { key: "red-soft", group: "Status colours", label: "Danger background" },
  { key: "blue", group: "Status colours", label: "Info / leave" },
  { key: "blue-soft", group: "Status colours", label: "Info background" },
  { key: "violet", group: "Status colours", label: "Holiday / insurer" },
  { key: "violet-soft", group: "Status colours", label: "Holiday background" },

  { key: "stage-new", group: "CRM & maps", label: "CRM: New" },
  { key: "stage-contacted", group: "CRM & maps", label: "CRM: Contacted" },
  { key: "stage-qualified", group: "CRM & maps", label: "CRM: Qualified" },
  { key: "stage-quoted", group: "CRM & maps", label: "CRM: Quoted" },
  { key: "map-route", group: "CRM & maps", label: "Map: route to patient" },
  { key: "map-live", group: "CRM & maps", label: "Map: clinician on the way" },
];

export type Colors = Record<string, string>;

const ROYAL: Colors = {
  navy: "#1b2245", navy2: "#232c66", "navy-soft": "#eef0f8", "on-primary": "#ffffff", "on-primary-mut": "#c8cce0",
  gold: "#c9a45c", goldt: "#9a7b3a", "gold-soft": "#faf4e6", "on-gold": "#1b2245",
  "side-bg": "#141a38", "side-panel": "#1b2245", "side-txt": "#c9cde0", "side-txt2": "#a9aecb", "side-strong": "#ffffff", "side-mut": "#8e94b3",
  "side-head": "#7e85a8", "side-open": "#e7d3a6", "side-line": "#2a3260", "side-line2": "#3a4372", "side-hover": "#202752",
  "side-active-bg": "#c9a45c", "side-active-txt": "#141a38",
  bg: "#f6f7fb", card: "#ffffff", soft: "#f1f3f8", soft2: "#fafbfe", line: "#e6e8ef", line2: "#cdd2e0", ink: "#1a1d2b", txt: "#3a3f55", mut: "#6b7085",
  green: "#1f7a45", "green-soft": "#e8f5ee", amber: "#b7791f", "amber-soft": "#fdf3e1", red: "#b42318", "red-soft": "#fce8e8",
  blue: "#1d5fa8", "blue-soft": "#e7f0fb", violet: "#5b3fa8", "violet-soft": "#efeafb",
  "stage-new": "#3b5bdb", "stage-contacted": "#5f3dc4", "stage-qualified": "#0c8599", "stage-quoted": "#c9a45c", "map-route": "#1b2245", "map-live": "#c9a45c",
};

export const PRESETS: { id: string; name: string; note: string; colors: Colors }[] = [
  { id: "royal", name: "Royal navy & gold", note: "The Royal Doctor brand (default)", colors: ROYAL },
  {
    id: "teal", name: "Medical teal", note: "Calm clinical teal with a mint accent",
    colors: { ...ROYAL, navy: "#0f4c5c", navy2: "#176b7d", "navy-soft": "#e6f3f5", gold: "#2bb3a3", goldt: "#167a6f", "gold-soft": "#e5f6f3", "on-gold": "#0b3540",
      "side-bg": "#0b3540", "side-panel": "#0f4352", "side-txt": "#cde3e7", "side-txt2": "#a5c6cc", "side-mut": "#86aab1", "side-head": "#7fa3aa", "side-open": "#9fe3d9",
      "side-line": "#1a5463", "side-line2": "#246b7c", "side-hover": "#124554", "side-active-bg": "#2bb3a3", "side-active-txt": "#08282f",
      bg: "#f4f8f9", soft: "#eef4f5", "stage-quoted": "#2bb3a3", "map-route": "#0f4c5c", "map-live": "#2bb3a3" },
  },
  {
    id: "blue", name: "Clean blue", note: "Bright corporate blue with an amber accent",
    colors: { ...ROYAL, navy: "#1e40af", navy2: "#2b55d4", "navy-soft": "#e8eefc", gold: "#f59e0b", goldt: "#b45309", "gold-soft": "#fef3dc", "on-gold": "#1f2937",
      "side-bg": "#0f172a", "side-panel": "#1e293b", "side-txt": "#cbd5e1", "side-txt2": "#94a3b8", "side-mut": "#8090a8", "side-head": "#7486a0", "side-open": "#fcd34d",
      "side-line": "#273449", "side-line2": "#334155", "side-hover": "#1a2539", "side-active-bg": "#f59e0b", "side-active-txt": "#0f172a",
      bg: "#f5f7fb", ink: "#111827", txt: "#374151", mut: "#6b7280", "stage-quoted": "#f59e0b", "map-route": "#1e40af", "map-live": "#f59e0b" },
  },
  {
    id: "emerald", name: "Emerald", note: "Deep green with a warm gold accent",
    colors: { ...ROYAL, navy: "#064e3b", navy2: "#0b6b52", "navy-soft": "#e6f4ef", gold: "#d4a017", goldt: "#8f6a0c", "gold-soft": "#fbf3dc", "on-gold": "#052e25",
      "side-bg": "#052e25", "side-panel": "#073b30", "side-txt": "#cfe5dc", "side-txt2": "#a3c7b9", "side-mut": "#86ab9d", "side-head": "#7ea597", "side-open": "#f0d27a",
      "side-line": "#0d4a3c", "side-line2": "#13604e", "side-hover": "#08392e", "side-active-bg": "#d4a017", "side-active-txt": "#052e25",
      bg: "#f5f8f6", soft: "#eef4f1", "stage-quoted": "#d4a017", "map-route": "#064e3b", "map-live": "#d4a017" },
  },
  {
    id: "dark", name: "Dark mode", note: "Easy on the eyes at night",
    colors: { ...ROYAL, navy: "#7c8cff", navy2: "#5a68d8", "navy-soft": "#232a4a", "on-primary": "#0f1220", "on-primary-mut": "#2b3160",
      gold: "#d8b46a", goldt: "#e7c88a", "gold-soft": "#2e2817", "on-gold": "#14161f",
      "side-bg": "#0b0d18", "side-panel": "#151a2e", "side-txt": "#c9cde0", "side-txt2": "#9ea4c2", "side-mut": "#7a809d", "side-head": "#6f7697", "side-open": "#e7d3a6",
      "side-line": "#20263f", "side-line2": "#2d3456", "side-hover": "#161b30", "side-active-bg": "#d8b46a", "side-active-txt": "#0b0d18",
      bg: "#0f1220", card: "#171b2e", soft: "#1e2338", soft2: "#1a1f33", line: "#2a3050", line2: "#3a4166", ink: "#eef0f8", txt: "#c9cde0", mut: "#8e94b3",
      green: "#4ccf86", "green-soft": "#13301f", amber: "#f0b45b", "amber-soft": "#33260f", red: "#ff7a6e", "red-soft": "#3a1717",
      blue: "#7fb2ff", "blue-soft": "#162a45", violet: "#b9a2ff", "violet-soft": "#2a2147",
      "stage-new": "#7c8cff", "stage-contacted": "#a78bfa", "stage-qualified": "#38c5d6", "stage-quoted": "#d8b46a", "map-route": "#5a68d8", "map-live": "#d8b46a" },
  },
];

export const DEFAULT_COLORS = ROYAL;
export const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

/** Saved theme (JSON) → full colour set; anything missing or invalid falls back to the default. */
export function resolveTheme(saved: string | null | undefined): { preset: string; colors: Colors } {
  let parsed: { preset?: string; colors?: Record<string, unknown> } = {};
  try { parsed = saved ? JSON.parse(saved) : {}; } catch { parsed = {}; }
  const base = PRESETS.find((p) => p.id === parsed.preset)?.colors ?? DEFAULT_COLORS;
  const colors: Colors = { ...DEFAULT_COLORS, ...base };
  for (const t of TOKENS) { const v = parsed.colors?.[t.key]; if (isHex(v)) colors[t.key] = v.toLowerCase(); }
  return { preset: parsed.preset ?? "royal", colors };
}

/** The CSS printed into every command-center page. Only validated #rrggbb values reach it. */
export function themeCss(colors: Colors) {
  const vars = TOKENS.map((t) => `--${t.key}:${isHex(colors[t.key]) ? colors[t.key] : DEFAULT_COLORS[t.key]}`).join(";");
  return `:root{${vars}}`;
}

/** WCAG contrast ratio of two #rrggbb colours (1–21). */
export function contrast(a: string, b: string) {
  const lum = (h: string) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  if (!isHex(a) || !isHex(b)) return 21;
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Pairs that must stay readable, checked as you edit. */
export const READABLE: [fg: string, bg: string, what: string][] = [
  ["ink", "card", "Main text on cards"], ["txt", "card", "Body text on cards"], ["mut", "card", "Muted text on cards"],
  ["on-primary", "navy", "Text on primary buttons"], ["on-gold", "gold", "Text on accent buttons"],
  ["side-txt", "side-bg", "Sidebar links"], ["side-active-txt", "side-active-bg", "Current page in the sidebar"],
  ["green", "green-soft", "Success tags"], ["amber", "amber-soft", "Warning tags"], ["red", "red-soft", "Danger tags"],
];
