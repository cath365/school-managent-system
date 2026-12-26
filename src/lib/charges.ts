/** The kinds of charge a school bills for. Each invoice line has one, so the platform's commission can depend on it and income can be told apart. */
export const CHARGE_TYPES: Record<string, string> = {
  fees: "School fees",
  registration: "Registration and admission",
  exam: "Examination fees",
  transport: "Transport",
  boarding: "Boarding (hostel)",
  uniform: "Uniforms",
  event: "School events",
  service: "Other school services",
  other: "Other charges",
};
export const CHARGE_KEYS = Object.keys(CHARGE_TYPES);
export const chargeType = (v: unknown) => (typeof v === "string" && v in CHARGE_TYPES ? v : "fees");
