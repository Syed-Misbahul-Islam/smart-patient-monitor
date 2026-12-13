const timeFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const shortTimeFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const dateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const dayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "2-digit", month: "short" });

const toDate = (v: string | number | Date | null | undefined) => {
  if (v == null || v === "") return new Date();
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? new Date() : d;
};

export const fmtTime = (v: string | number | Date | null | undefined) => (v ? timeFmt.format(toDate(v)) : "—");
export const fmtShortTime = (v: string | number | Date | null | undefined) => (v ? shortTimeFmt.format(toDate(v)) : "—");
export const fmtDateTime = (v: string | number | Date | null | undefined) => (v ? dateTimeFmt.format(toDate(v)) : "—");
export const fmtDate = (v: string | number | Date | null | undefined) => (v ? dateFmt.format(toDate(v)) : "—");
export const fmtDay = (v: string | number | Date | null | undefined) => (v ? dayFmt.format(toDate(v)) : "—");

/** "just now", "42 s ago", "6 min ago", "3 h 12 min ago", "2 d ago" */
export function fmtAgo(v: string | number | Date | undefined | null, now = Date.now()): string {
  if (v == null || v === "") return "never";
  const ms = now - toDate(v).getTime();
  if (!Number.isFinite(ms)) return "unknown";
  if (ms < 0) return "just now";
  const s = Math.floor(ms / 1000);
  if (s < 5) return "just now";
  if (s < 60) return `${s} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} h ${m % 60} min ago` : `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} d ago`;
}

export function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

export function fmtPct(v: number, digits = 0) {
  return `${(v * 100).toFixed(digits)}%`;
}

export function initials(name?: string) {
  if (!name) return "?";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export const CATEGORY_LABEL = {
  vital_threshold: "Vital outside range",
  fall_event: "Fall event",
  poor_contact: "Poor sensor contact",
  device_offline: "Device offline",
  data_transmission: "Data transmission",
} as const;

export const CONTACT_LABEL = {
  good: "Good contact",
  poor: "Poor contact",
  no_contact: "No contact",
  unknown: "Contact unknown",
} as const;

export const ROLE_LABEL = { admin: "Administrator", doctor: "Doctor", nurse: "Nurse" } as const;
