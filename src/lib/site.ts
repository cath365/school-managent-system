import { PAPER_COLORS } from "./papers";

/* A school's own website: what it can hold, ready-made suggestions, and the cleaning of what comes in.
   Pure functions, used by the website, the editor and the tests. */

export const SITE_ICONS = ["classroom", "lab", "computer", "library", "sport", "field", "bus", "bed", "food", "health", "shield", "water", "wifi", "chapel", "garden", "graduate", "code", "run", "music", "art", "language", "maths", "club", "trophy", "teacher", "heart", "star", "globe"] as const;
export type SiteIcon = (typeof SITE_ICONS)[number];
export type SiteItem = { icon: SiteIcon; title: string; text: string; photo: string | null };
export type Site = {
  color: string; headline: string; highlight: string; intro: string; hero: string | null; campus: string | null;
  strengths: { icon: SiteIcon; title: string }[]; facilities: SiteItem[]; programmes: SiteItem[]; quotes: { text: string; who: string }[];
  head: { name: string; title: string; text: string; photo: string | null };
  founded: number | null; awards: number | null; showStudents: boolean; showTeachers: boolean; passRate: number | null;
  whatsapp: string; hours: string; facebook: string; instagram: string; youtube: string; tiktok: string;
};
export const SITE_LIMITS = { strengths: 4, facilities: 8, programmes: 8, quotes: 3 } as const;

const text = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const uuid = (x: unknown) => (typeof x === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x) ? x.toLowerCase() : null);
const whole = (x: unknown, min: number, max: number) => { const n = typeof x === "number" ? x : typeof x === "string" && /^\d{1,6}$/.test(x.trim()) ? Number(x) : NaN; return Number.isInteger(n) && n >= min && n <= max ? n : null; };
const icon = (x: unknown, d: SiteIcon): SiteIcon => ((SITE_ICONS as readonly unknown[]).includes(x) ? (x as SiteIcon) : d);
const list = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is Record<string, unknown> => !!y && typeof y === "object") : []);
/** A link to one of the school's own pages. Only the service's real address is kept, so nobody can plant another link. */
function social(x: unknown, hosts: string[]) {
  let v = text(x, 200); if (!v) return ""; if (/^@?[\w.-]+$/.test(v) && !v.includes(".com")) v = `https://${hosts[0]}/${hosts[0] === "www.tiktok.com" || hosts[0] === "www.youtube.com" ? "@" : ""}${v.replace(/^@/, "")}`; if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  try { const u = new URL(v); return hosts.some((h) => u.hostname === h || u.hostname === h.replace(/^www\./, "") || u.hostname === h.replace(/^www\./, "m.")) ? `https://${u.hostname}${u.pathname}${u.search}` : ""; } catch { return ""; }
}

/** What is stored, made complete and safe. Anything odd is left out. */
export function siteOf(raw: unknown): Site {
  const x = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>; const h = (x.head && typeof x.head === "object" ? x.head : {}) as Record<string, unknown>; const year = new Date().getUTCFullYear();
  const items = (k: "facilities" | "programmes", d: SiteIcon) => list(x[k]).map((y) => ({ icon: icon(y.icon, d), title: text(y.title, 60), text: text(y.text, 260), photo: uuid(y.photo) })).filter((y) => y.title).slice(0, SITE_LIMITS[k]);
  return {
    color: typeof x.color === "string" && Object.hasOwn(PAPER_COLORS, x.color) ? x.color : "navy", headline: text(x.headline, 110), highlight: text(x.highlight, 60), intro: text(x.intro, 320), hero: uuid(x.hero), campus: uuid(x.campus),
    strengths: list(x.strengths).map((y) => ({ icon: icon(y.icon, "star"), title: text(y.title, 40) })).filter((y) => y.title).slice(0, SITE_LIMITS.strengths),
    facilities: items("facilities", "classroom"), programmes: items("programmes", "graduate"),
    quotes: list(x.quotes).map((y) => ({ text: text(y.text, 400), who: text(y.who, 80) })).filter((y) => y.text).slice(0, SITE_LIMITS.quotes),
    head: { name: text(h.name, 80), title: text(h.title, 60), text: text(h.text, 1200), photo: uuid(h.photo) },
    founded: whole(x.founded, 1800, year), awards: whole(x.awards, 1, 9999), passRate: whole(x.passRate, 1, 100), showStudents: x.showStudents === true, showTeachers: x.showTeachers === true, // nothing is counted in public until the school agrees
    whatsapp: text(x.whatsapp, 25).replace(/[^\d+ ]/g, ""), hours: text(x.hours, 80),
    facebook: social(x.facebook, ["www.facebook.com", "web.facebook.com", "fb.com"]), instagram: social(x.instagram, ["www.instagram.com"]), youtube: social(x.youtube, ["www.youtube.com", "youtu.be"]), tiktok: social(x.tiktok, ["www.tiktok.com", "vm.tiktok.com"]),
  };
}
/** Every picture a website uses. */
export const sitePhotos = (x: Site) => [x.hero, x.campus, x.head.photo, ...x.facilities.map((y) => y.photo), ...x.programmes.map((y) => y.photo)].filter((y): y is string => !!y);
/** Leaves out pictures that aren't the school's own. */
export function keepPhotos(x: Site, own: Set<string>): Site {
  const ok = (id: string | null) => (id && own.has(id) ? id : null); const each = (l: SiteItem[]) => l.map((y) => ({ ...y, photo: ok(y.photo) }));
  return { ...x, hero: ok(x.hero), campus: ok(x.campus), head: { ...x.head, photo: ok(x.head.photo) }, facilities: each(x.facilities), programmes: each(x.programmes) };
}

/** The headline in three pieces, the middle one in gold. */
export function marked(headline: string, highlight: string): [string, string, string] {
  const at = highlight ? headline.toLowerCase().indexOf(highlight.toLowerCase()) : -1; if (at < 0) return [headline, "", ""];
  return [headline.slice(0, at), headline.slice(at, at + highlight.length), headline.slice(at + highlight.length)];
}
/** 72 becomes "70+", so the number stays true as it changes. Small numbers are shown as they are. */
export const roundish = (n: number) => (n >= 1000 ? `${(Math.floor(n / 100) * 100).toLocaleString("en")}+` : n >= 20 ? `${Math.floor(n / 10) * 10}+` : String(n));
/** A number people can tap to open WhatsApp. Numbers written the local way (09…) get the country's code. */
export function whatsappLink(raw: string, country: string | null) {
  let n = raw.replace(/\D/g, ""); if (n.length < 8) return null; const codes: Record<string, string> = { zambia: "260", kenya: "254", tanzania: "255", uganda: "256", malawi: "265", zimbabwe: "263", rwanda: "250", "south africa": "27", botswana: "267", namibia: "264", ghana: "233", nigeria: "234", mozambique: "258", "dr congo": "243", burundi: "257" };
  if (n.startsWith("00")) n = n.slice(2); else if (n.startsWith("0")) n = `${codes[(country ?? "zambia").trim().toLowerCase()] ?? "260"}${n.slice(1)}`; return `https://wa.me/${n}`;
}
/** How much of the website is filled in, and the next thing to add. */
export function siteSteps(x: Site, school: { logoId: string | null; about: string | null; phone: string | null }, news: number) {
  return [["Add your school's logo", !!school.logoId, "/app/settings"], ["Write about your school", !!school.about, "/app/settings"], ["Add a large photo for the top", !!x.hero, "#top"], ["Add your facilities", x.facilities.length > 0, "#facilities"], ["Add your programmes", x.programmes.length > 0, "#programmes"], ["Add a photo of your buildings", !!x.campus, "#facilities"], ["Add a welcome from the head teacher", !!x.head.text, "#head"], ["Add what a parent says", x.quotes.length > 0, "#quotes"], ["Post your first news", news > 0, "/app/notices/new?audience=public"]] as [string, boolean, string][];
}

export const ICON_NAMES: Record<SiteIcon, string> = { classroom: "Open book", lab: "Laboratory flask", computer: "Computer", library: "Library", sport: "Ball", field: "Trees", bus: "Bus", bed: "Bed", food: "Food", health: "Heartbeat", shield: "Shield", water: "Water", wifi: "Internet", chapel: "Church", garden: "Plant", graduate: "Graduation cap", code: "Computer code", run: "Medal", music: "Music", art: "Paint", language: "Languages", maths: "Maths", club: "People", trophy: "Trophy", teacher: "Teaching board", heart: "Helping hand", star: "Star", globe: "Globe" };

/* ------------------------------------------------------------ suggestions to start from */

type Idea = { icon: SiteIcon; title: string; text: string };
export const IDEAS: { strengths: Omit<Idea, "text">[]; facilities: Idea[]; programmes: Idea[] } = {
  strengths: [{ icon: "classroom", title: "Quality teaching" }, { icon: "teacher", title: "Caring, trained teachers" }, { icon: "trophy", title: "Proud results" }, { icon: "heart", title: "Good character" }, { icon: "shield", title: "Safe school" }, { icon: "sport", title: "Sport for everyone" }, { icon: "computer", title: "Computer lessons" }, { icon: "globe", title: "Open to all" }],
  facilities: [
    { icon: "classroom", title: "Comfortable classrooms", text: "Bright, clean rooms where every learner has a desk." }, { icon: "lab", title: "Science laboratory", text: "Equipment for practical lessons in biology, chemistry and physics." },
    { icon: "sport", title: "Sports grounds", text: "Space for football, netball and athletics." }, { icon: "library", title: "Library", text: "Books for study and for the joy of reading." },
    { icon: "computer", title: "Computer room", text: "Computers for lessons and research." }, { icon: "bus", title: "School transport", text: "Safe travel between home and school." },
    { icon: "bed", title: "Boarding house", text: "A safe home during term, with staff always close by." }, { icon: "food", title: "Kitchen and dining", text: "Fresh meals prepared at school every day." },
    { icon: "health", title: "Sick bay", text: "First aid and care when a learner feels unwell." }, { icon: "water", title: "Clean water", text: "Safe drinking water and clean toilets." },
  ],
  programmes: [
    { icon: "graduate", title: "Strong academics", text: "The national curriculum, taught well and followed up with extra help." }, { icon: "code", title: "Computers and technology", text: "Computer skills that prepare learners for work and study." },
    { icon: "run", title: "Sport and health", text: "Training and matches that build fitness, discipline and teamwork." }, { icon: "music", title: "Music and culture", text: "Choir, dance and drama that bring out confidence." },
    { icon: "art", title: "Art and craft", text: "Drawing, making and designing with the hands." }, { icon: "language", title: "Languages", text: "Reading, writing and speaking with confidence." },
    { icon: "maths", title: "Maths and science club", text: "Puzzles, experiments and competitions after class." }, { icon: "club", title: "Clubs and leadership", text: "Clubs, prefects and projects that grow young leaders." },
  ],
};
