/**
 * Converts a reais input (`100`, `100,00`, `150.00`) to integer cents.
 * Returns null when the value is not a positive monetary amount.
 */
export function parsePriceToCents(raw: string): number | null {
  const normalized = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, frac = ''] = normalized.split('.');
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  return cents;
}

/** Formats integer cents back to a reais input (`12345` → `123,45`). */
export function formatCentsToReaisInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

/** Converts a `datetime-local` value to a UTC ISO string for the API. */
export function toIsoFromDatetimeLocal(value: string): string | null {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}

/** Converts a UTC ISO string to a `datetime-local` value in local time. */
export function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
