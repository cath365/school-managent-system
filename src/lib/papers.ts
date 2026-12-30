import { GALLERY } from "./gallery";

/** Designs a school can choose for its certificates and report cards. Names and choices only: the drawing is in components. */

export const PAPER_COLORS: Record<string, { label: string; main: string; deep: string; tint: string }> = {
  green: { label: "Green", main: "#0b6b45", deep: "#06432b", tint: "#e6f2ec" },
  navy: { label: "Navy blue", main: "#17386b", deep: "#0c2147", tint: "#e7ecf5" },
  burgundy: { label: "Burgundy", main: "#7d1a34", deep: "#520e20", tint: "#f6e8eb" },
  purple: { label: "Purple", main: "#4d2c80", deep: "#301a54", tint: "#eee9f6" },
  teal: { label: "Teal", main: "#0c6270", deep: "#063f49", tint: "#e4f1f3" },
  sky: { label: "Sky blue", main: "#1a68b3", deep: "#0d4077", tint: "#e5effa" },
  orange: { label: "Orange", main: "#b4500f", deep: "#763207", tint: "#fbeee4" },
  charcoal: { label: "Charcoal", main: "#343a45", deep: "#1b1f27", tint: "#eceef1" },
};
export const paperColor = (c?: string | null) => PAPER_COLORS[c && Object.hasOwn(PAPER_COLORS, c) ? c : "green"];

export const CERT_TEMPLATES: Record<string, string> = { classic: "Classic", royal: "Royal", elegant: "Elegant", diploma: "Diploma", modern: "Modern", award: "Award", junior: "Junior", letter: "Official letter" };
export const CERT_ABOUT: Record<string, string> = {
  classic: "Gold corners and a seal, for any occasion", royal: "Bold ribbons of colour and gold", elegant: "Fine lines and plenty of space", diploma: "Engraved border, for graduation",
  modern: "Clean, with a band of colour", award: "Medal and laurel, for prizes", junior: "Bright and cheerful, for young children", letter: "Upright page with the student's details, for leaving and character certificates",
};
/** Designs schools buy. The order is the order of the shop. */
export const PREMIUM: Record<string, { label: string; about: string; color: string; metal?: string; group?: string }> = {
  ...GALLERY,
  prestige: { label: "Prestige", about: "Deep colour and gold fans, for your highest honour", color: "navy" }, heritage: { label: "Heritage", about: "Engraved parchment with old lettering, like a university degree", color: "burgundy" },
  floral: { label: "Floral", about: "Leaves and blossoms with touches of gold", color: "green" }, chitenge: { label: "Chitenge", about: "A border of African cloth, full of colour", color: "teal" },
  portrait: { label: "Portrait", about: "With the student's photo in a gold ring", color: "navy" }, marble: { label: "Marble", about: "White marble with golden veins", color: "charcoal" },
  secure: { label: "Banknote", about: "Fine engraving that is hard to copy, with your school's name in tiny print", color: "green" }, wave: { label: "Ribbons", about: "Flowing ribbons of colour and gold", color: "sky" },
  graduate: { label: "Graduation day", about: "Caps in the air and a ribbon for the title", color: "purple" }, champion: { label: "Champion", about: "A trophy and bold stripes, for sport and competitions", color: "burgundy" },
  scholar: { label: "Scholar", about: "Science, books and maths, for academic prizes", color: "navy" }, rainbow: { label: "Rainbow", about: "A happy rainbow scene, for nursery and lower primary", color: "sky" },
  own: { label: "Your own background", about: "Upload your school's own design and the system writes the names on it", color: "navy" },
};
export const isPremium = (x: string) => Object.hasOwn(PREMIUM, x);
export const ALL_CERTS: Record<string, string> = { ...CERT_TEMPLATES, ...Object.fromEntries(Object.entries(PREMIUM).map(([k, v]) => [k, v.label])) };
export const certTemplate = (x?: string | null) => (x && Object.hasOwn(ALL_CERTS, x) ? x : "classic");

/** What a school may change on the designs it has bought. */
export const METALS: Record<string, { label: string; flat: string; stops: [string, string, string, string, string] }> = {
  gold: { label: "Gold", flat: "#c99a37", stops: ["#8a6418", "#d9b45a", "#f3dfa0", "#c99a37", "#7d5812"] }, silver: { label: "Silver", flat: "#8f99a8", stops: ["#6b7482", "#c3cad4", "#f4f6f9", "#a3acb9", "#5f6875"] },
  bronze: { label: "Bronze", flat: "#a9693a", stops: ["#6d3c1a", "#c98a56", "#ecc19a", "#b3713f", "#5f3315"] }, rose: { label: "Rose gold", flat: "#bd7b6d", stops: ["#8d5145", "#dba597", "#f8dcd3", "#c98878", "#80463b"] },
};
export const LETTERS: Record<string, string> = { script: "Flowing script", hand: "Handwriting", classic: "Classic", capitals: "Roman capitals", old: "Old English", modern: "Modern" };
/** The school's logo, faded across a report card or certificate. */
export const MARK_LOOKS: Record<string, { label: string; ink: number }> = { faint: { label: "Faint", ink: 0.06 }, medium: { label: "Medium", ink: 0.11 }, strong: { label: "Strong", ink: 0.17 } };
export const MARK_SIZES: Record<string, { label: string; em: number }> = { small: { label: "Small", em: 34 }, medium: { label: "Medium", em: 52 }, large: { label: "Large", em: 68 } };
export const markNames = (t: (x: string) => string) => ({ looks: Object.fromEntries(Object.entries(MARK_LOOKS).map(([k, v]) => [k, t(v.label)])), sizes: Object.fromEntries(Object.entries(MARK_SIZES).map(([k, v]) => [k, t(v.label)])) });
export type CertOptions = { main?: string; metal?: string; head?: string; name?: string; logo?: string; mark?: boolean; markLook?: string; markSize?: string; number?: boolean; sign1?: string; sign2?: string; stamp?: string; back?: string; top?: number; light?: boolean };
export const CERT_PICTURES = ["sign1", "sign2", "stamp", "back"] as const;
export function certOptions(raw: unknown): CertOptions {
  const x = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>; const one = (k: string, o: object) => (typeof x[k] === "string" && Object.hasOwn(o, x[k] as string) ? (x[k] as string) : undefined); const id = (k: string) => (typeof x[k] === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x[k] as string) ? (x[k] as string).toLowerCase() : undefined);
  const top = Math.round(Number(x.top)); const o: CertOptions = { main: typeof x.main === "string" && /^#[0-9a-f]{6}$/i.test(x.main) ? x.main.toLowerCase() : undefined, metal: one("metal", METALS), head: one("head", LETTERS), name: one("name", LETTERS), logo: one("logo", { small: 1, large: 1, none: 1 }), mark: x.mark === true || undefined, markLook: one("markLook", MARK_LOOKS), markSize: one("markSize", MARK_SIZES), number: x.number === true || undefined, light: x.light === true || undefined, sign1: id("sign1"), sign2: id("sign2"), stamp: id("stamp"), back: id("back"), top: Number.isFinite(top) && top > 0 && top <= 50 ? top : undefined };
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as CertOptions;
}
/** Free designs keep only the watermark; everything else is for premium designs. */
export const markOnly = (o: CertOptions): CertOptions => (o.mark ? { mark: true, ...(o.markLook && { markLook: o.markLook }), ...(o.markSize && { markSize: o.markSize }) } : {});
const mix = (hex: string, to: number, k: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k) + to * k).toString(16).padStart(2, "0")).join("");
/** Main, deep and tint from the one colour a school picks. A very pale choice is darkened so the words stay readable. */
export function ownColor(hex: string) { const light = [1, 3, 5].reduce((n, i, k) => n + parseInt(hex.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][k], 0); const main = light > 150 ? mix(hex, 0, 0.45) : hex; return { main, deep: mix(main, 0, 0.38), tint: mix(main, 255, 0.9) }; }

/* What the designs cost, until the owner sets prices. Bought once, kept for good. */
export type DesignPrices = { prices?: Record<string, number>; pack?: number; stamp?: number; sms?: Record<string, number> };
const START: Record<string, [number, number, number, number]> = { ZMW: [50, 100, 400, 45], USD: [3, 5, 20, 2] };
export function designPrices(raw: DesignPrices | null | undefined, currency: string) {
  const d = START[currency] ?? START.ZMW; const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0; return { prices: Object.fromEntries(Object.keys(PREMIUM).map((k) => [k, ok(raw?.prices?.[k]) ? raw!.prices![k] : k === "own" ? d[1] : d[0]])) as Record<string, number>, pack: ok(raw?.pack) ? raw!.pack! : d[2], stamp: ok(raw?.stamp) ? raw!.stamp! : d[3] };
}
export const designName = (item: string) => (item === "all" ? "All premium certificate designs" : item === "stamp" ? "Date stamp, 3 months" : item.startsWith("sms-") ? `SMS bundle: ${item.slice(4)} messages` : `Certificate design: ${PREMIUM[item]?.label ?? item}`);

/** Wording to start from. Schools change it as they like. */
export const CERT_WORDING: { key: string; name: string; heading: string; body: string; template: string }[] = [
  { key: "completion", template: "classic", name: "Certificate of completion", heading: "Certificate of Completion", body: "This is to certify that {name} has successfully completed the programme of study in {class} at {school} in the {session} academic session." },
  { key: "excellence", template: "royal", name: "Academic excellence", heading: "Certificate of Academic Excellence", body: "This certificate is proudly presented to {name} of {class} in recognition of outstanding academic performance during the {session} academic session." },
  { key: "graduation", template: "diploma", name: "Graduation", heading: "Certificate of Graduation", body: "The head and staff of {school} certify that {name} has fulfilled all the requirements of the school and has this day graduated from {class}." },
  { key: "attendance", template: "elegant", name: "Perfect attendance", heading: "Certificate of Perfect Attendance", body: "This certificate is awarded to {name} of {class} for attending every school day, on time and ready to learn, in the {session} academic session." },
  { key: "sport", template: "award", name: "Sports award", heading: "Sports Award", body: "Awarded to {name} of {class} for skill, effort and team spirit in school sports during the {session} academic session." },
  { key: "leadership", template: "award", name: "Leadership", heading: "Leadership Award", body: "Awarded to {name} of {class} with thanks for faithful service and good example as a student leader in the {session} academic session." },
  { key: "participation", template: "modern", name: "Participation", heading: "Certificate of Participation", body: "This is to certify that {name} of {class} took an active part in school activities at {school} during the {session} academic session." },
  { key: "welldone", template: "junior", name: "Well done", heading: "Well Done!", body: "Congratulations to {name} of {class} for working hard, being kind and always trying their best!" },
  { key: "character", template: "letter", name: "Character certificate", heading: "Character Certificate", body: "This is to certify that {name}, admission number {admission_no}, was a student of {class} at {school}.\n\nDuring this time the student was honest, respectful and of good conduct. We know of nothing against the student's character and wish them every success." },
  { key: "leaving", template: "letter", name: "School leaving certificate", heading: "School Leaving Certificate", body: "This is to certify that {name}, admission number {admission_no}, was admitted to {school} on {joined} and was last enrolled in {class} in the {session} academic session.\n\nThe student leaves the school in good standing, and all school property has been returned." },
];

/* ---------------------------------------------------------------- report cards */

export const REPORT_TEMPLATES: Record<string, string> = { classic: "Classic", modern: "Modern", detailed: "Detailed", formal: "Formal", compact: "Compact", junior: "Junior" };
export const REPORT_ABOUT: Record<string, string> = {
  classic: "Framed page with your logo in the middle", modern: "Band of colour and clear figures", detailed: "With a chart against the class average",
  formal: "Plain black lines, saves ink", compact: "Half a page, so two fit on one sheet", junior: "Bright, with stars, for young children",
};
/** What a report card may show, and whether it does until the school decides. */
export const REPORT_PARTS: Record<string, { label: string; on: boolean }> = {
  photo: { label: "Student's photo", on: true }, exams: { label: "Marks of each exam", on: true }, average: { label: "Class average in each subject", on: false }, place: { label: "Place in class", on: true },
  attendance: { label: "Attendance", on: true }, key: { label: "What the grades mean", on: true }, next: { label: "When the next term starts", on: true }, parent: { label: "A line for the parent to sign", on: true }, watermark: { label: "The school's logo as a watermark", on: false },
};
export type ReportStyle = { template?: string; color?: string; parts?: Record<string, boolean>; markLook?: string; markSize?: string };
export function reportStyle(x: ReportStyle | null | undefined) {
  const template = x?.template && Object.hasOwn(REPORT_TEMPLATES, x.template) ? x.template : "classic";
  return { template, color: x?.color && Object.hasOwn(PAPER_COLORS, x.color) ? x.color : "green", markLook: x?.markLook && Object.hasOwn(MARK_LOOKS, x.markLook) ? x.markLook : "faint", markSize: x?.markSize && Object.hasOwn(MARK_SIZES, x.markSize) ? x.markSize : "medium", parts: Object.fromEntries(Object.entries(REPORT_PARTS).map(([k, v]) => [k, x?.parts?.[k] ?? v.on])) as Record<string, boolean> };
}

/** Fills {name} and the other words. The first {name} is taken out, because most designs write it large on a line of its own. */
export function wording(body: string, vars: Record<string, string>) {
  const put = (x: string) => x.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? (k === "class" || k === "date" ? vars[k].replace(/ /g, "\u00a0") : vars[k]) : m));
  const at = body.indexOf("{name}"); if (at < 0) return { before: "", name: "", after: put(body).trim(), whole: put(body).trim(), dated: body.includes("{date}") };
  return { before: put(body.slice(0, at)).trim(), name: vars.name ?? "", after: put(body.slice(at + 6)).replace(/^[\s,;:]+/, "").trim(), whole: put(body).trim(), dated: body.includes("{date}") };
}
