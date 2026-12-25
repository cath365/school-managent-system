/** Money worked out in whole cents, so sums and shares come out exact. Pure functions, covered by tests.
    Amounts arrive from the database as numbers with at most two decimals; they are turned into cents once, worked on, and turned back. */

/** 12.35 -> 1235. The tiny nudge stops 1.005 (stored as 1.00499...) from rounding down. */
export const toCents = (n: number) => Math.round(n * 100 + (n >= 0 ? 1e-7 : -1e-7));
export const fromCents = (c: number) => c / 100;

/** A percentage of an amount in cents, rounded to the nearest cent, half a cent upwards. `percent` may have up to 4 decimals (1.25 means 1.25%). */
export function percentOf(cents: number, percent: number) {
  const p = BigInt(Math.round(percent * 10_000)); // 1.25% -> 12500
  const x = BigInt(cents) * p; const whole = 1_000_000n; // cents × percent × 10 000 / (100 × 10 000)
  const q = x / whole, r = x % whole;
  return Number(r * 2n >= whole ? q + 1n : q);
}

/** Splits `cents` over the weights so that the parts add up to exactly `cents` (largest remainder first). */
export function shareOut(cents: number, weights: number[]) {
  const total = weights.reduce((a, b) => a + b, 0); if (!weights.length) return [];
  if (total <= 0) return weights.map((_, i) => (i === 0 ? cents : 0));
  const raw = weights.map((w) => (cents * w) / total); const parts = raw.map(Math.floor); let left = cents - parts.reduce((a, b) => a + b, 0);
  const order = raw.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) { if (left <= 0) break; parts[i]++; left--; }
  return parts;
}
