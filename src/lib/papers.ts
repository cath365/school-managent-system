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
export const certTemplate = (x?: string | null) => (x && Object.hasOwn(CERT_TEMPLATES, x) ? x : "classic");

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
  attendance: { label: "Attendance", on: true }, key: { label: "What the grades mean", on: true }, next: { label: "When the next term starts", on: true }, parent: { label: "A line for the parent to sign", on: true },
};
export type ReportStyle = { template?: string; color?: string; parts?: Record<string, boolean> };
export function reportStyle(x: ReportStyle | null | undefined) {
  const template = x?.template && Object.hasOwn(REPORT_TEMPLATES, x.template) ? x.template : "classic";
  return { template, color: x?.color && Object.hasOwn(PAPER_COLORS, x.color) ? x.color : "green", parts: Object.fromEntries(Object.entries(REPORT_PARTS).map(([k, v]) => [k, x?.parts?.[k] ?? v.on])) as Record<string, boolean> };
}

/** Fills {name} and the other words. The first {name} is taken out, because most designs write it large on a line of its own. */
export function wording(body: string, vars: Record<string, string>) {
  const put = (x: string) => x.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? (k === "class" || k === "date" ? vars[k].replace(/ /g, "\u00a0") : vars[k]) : m));
  const at = body.indexOf("{name}"); if (at < 0) return { before: "", name: "", after: put(body).trim(), whole: put(body).trim(), dated: body.includes("{date}") };
  return { before: put(body.slice(0, at)).trim(), name: vars.name ?? "", after: put(body.slice(at + 6)).replace(/^[\s,;:]+/, "").trim(), whole: put(body).trim(), dated: body.includes("{date}") };
}
