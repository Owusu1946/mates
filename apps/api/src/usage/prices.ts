export const PRICE_VERSION = 2;

const DEFAULTS = {
  CALL_MINUTE: 31_600,
  MEETING_MINUTE: 31_600 + 8_333,
  BROWSER_MINUTE: 2_000,
  SANDBOX_MINUTE: 2_100,
  COMPUTER_MINUTE: 5_520,
  SEARCH_FAST: 1_000,
  SEARCH_ADVANCED: 5_000,
  EXTRACT_URL: 1_000,
  TRANSCRIBE_MINUTE: 4_300,
} as const;

export type PriceName = keyof typeof DEFAULTS;

export function price(name: PriceName): number {
  const raw = process.env[`PRICE_${name}`];
  const value = raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : DEFAULTS[name];
}

export function perMinute(name: PriceName, seconds: number, minimumSeconds = 0): number {
  return Math.round((price(name) * Math.max(seconds, minimumSeconds)) / 60);
}
