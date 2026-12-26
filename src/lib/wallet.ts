/* Mobile money numbers: which Zambian network a number is on, and checking the number a worker's salary is sent to. Pure functions. */
import { smsNumber } from "./sms-count";

export const NETWORKS: Record<string, string> = { airtel: "Airtel", mtn: "MTN", zamtel: "Zamtel" };

/** The network from the first digits of a Zambian number, given as 260971234567. Null when it isn't Airtel, MTN or Zamtel. */
export function zambiaNetwork(intl: string) { const p = intl.replace(/^\+?260/, "").slice(0, 2); return ({ 96: "mtn", 76: "mtn", 97: "airtel", 77: "airtel", 95: "zamtel", 75: "zamtel" } as Record<string, string>)[p] ?? null; }

/** A mobile money number written the one way, +260971234567, or why it can't be one. A Zambian number must be on Airtel, MTN or Zamtel. */
export function walletNumber(raw: string, country?: string | null): { number: string } | { error: string } {
  const n = smsNumber(raw, country);
  if (!n) return { error: "enter the whole number, such as 097 123 4567." };
  if (n.startsWith("+260") && (!/^\+260\d{9}$/.test(n) || !zambiaNetwork(n))) return { error: "use an Airtel, MTN or Zamtel number, such as 097 123 4567." };
  return { number: n };
}
