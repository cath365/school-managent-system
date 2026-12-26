import type { Discount } from "@/lib/discounts";

export const PLACES: Record<number, string> = { 2: "second child", 3: "third child", 4: "fourth child or later" };

/** How one discount reads on an invoice: "Bursary: CDF bursary (50%)", "Sibling discount: third child, 15%" or "Discount". */
export function DiscountLine({ d, t }: { d: Discount; t: (x: string) => string }) {
  if (d.kind === "bursary") return <>{t("Bursary")}: {d.name}{d.percent ? ` (${d.percent}%)` : ""}</>;
  if (d.kind === "sibling") return <>{t("Sibling discount")}: {t(PLACES[Math.min(4, d.place ?? 2)])}, {d.percent}%</>;
  return <>{t("Discount")}</>;
}
