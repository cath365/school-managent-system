/* Counting SMS, as the networks do: 160 plain letters fit in one message, or 70 when the text has letters outside the plain set. Pure functions. */
const GSM = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà", EXT = "^{}\\[~]|€";
export function smsParts(text: string) {
  let n = 0; for (const ch of text) { if (GSM.includes(ch)) n++; else if (EXT.includes(ch)) n += 2; else { const u = [...text].length; return u <= 70 ? 1 : Math.ceil(u / 67); } }
  return n <= 160 ? 1 : Math.ceil(n / 153);
}
const CODES: Record<string, string> = { zambia: "260", kenya: "254", tanzania: "255", uganda: "256", malawi: "265", zimbabwe: "263", rwanda: "250", "south africa": "27", botswana: "267", namibia: "264", ghana: "233", nigeria: "234", mozambique: "258", "dr congo": "243", burundi: "257" };
/** +260971234567 from 0971 234 567, 260971234567 or +260 97…; null when it can't be a phone number. */
export function smsNumber(raw: string | null | undefined, country?: string | null) {
  let n = (raw ?? "").replace(/[^\d+]/g, ""); if (n.startsWith("+")) n = n.slice(1); else if (n.startsWith("00")) n = n.slice(2); else if (n.startsWith("0")) n = `${CODES[(country ?? "zambia").trim().toLowerCase()] ?? "260"}${n.slice(1)}`;
  n = n.replace(/\D/g, ""); return n.length >= 11 && n.length <= 13 ? `+${n}` : null;
}
/** Bundles schools buy from the owner: size → price. */
export const SMS_PACKS = [200, 1000, 5000] as const;
const START: Record<string, number[]> = { ZMW: [70, 300, 1250], USD: [4, 15, 60] };
export const smsPrices = (raw: Record<string, number> | null | undefined, currency: string) => Object.fromEntries(SMS_PACKS.map((n, i) => [n, typeof raw?.[n] === "number" && raw[n] >= 0 ? raw[n] : (START[currency] ?? START.ZMW)[i]])) as Record<number, number>;
/** Fills {parent}, {child}, {balance} and {school}. */
export const fillSms = (text: string, v: Record<string, string>) => text.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(v, k) ? v[k] : m));

const TITLES = new Set("mr mrs ms miss mister mistress madam madame sir dr doctor prof professor pastor rev reverend bishop father fr hon honourable eng engineer chief bwana bw bi mme mlle m".split(" "));
const KIN = new Set("mama baba bana ba bashi tata taata mum dad mother aunt auntie uncle sister brother".split(" "));
/** How a text greets someone, from the name they gave: "Grace" for Grace Mwale, "Mr Banda" for Mr Joseph Banda, "Mama Chipo" for Mama Chipo Banda. A couple, or a name that starts with an initial, stays as written. */
export function callName(name: string | null | undefined) {
  const w = (name ?? "").trim().split(/\s+/).filter(Boolean); if (w.length < 2) return w[0] ?? "";
  const plain = (x: string) => x.toLowerCase().replace(/[.,]/g, "");
  if (w.some((x) => /^(&|and|et|na)$/i.test(x))) return w.join(" ");
  if (KIN.has(plain(w[0]))) return `${w[0]} ${w[1]}`;
  if (TITLES.has(plain(w[0]))) return `${w[0]} ${w.at(-1)}`;
  return /^\p{L}\.?$/u.test(w[0]) ? w.join(" ") : w[0];
}
