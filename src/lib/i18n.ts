import { fr } from "./lang/fr";
import { sw } from "./lang/sw";

export const LANGS = { en: "English", fr: "Français", sw: "Kiswahili" } as const;
export type Lang = keyof typeof LANGS;
export type T = (text: string) => string;
const DICT: Record<string, Record<string, string>> = { fr, sw };
/* Messages with a number or name in them, such as "{1} is required.", become patterns. */
const PATTERNS = Object.fromEntries(Object.entries(DICT).map(([lang, d]) => [lang, Object.entries(d).filter(([k]) => /\{\d\}/.test(k)).map(([k, v]) => ({
  match: new RegExp(`^${k.split(/\{\d\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.+)")}$`, "s"), text: v,
})).sort((a, b) => b.match.source.length - a.match.source.length)]));
/** English text is the key. Anything not translated yet is shown in English. */
export const translator = (lang: string): T => (text) => DICT[lang]?.[text] ?? text;
/** The same for messages that were already put together, such as errors. */
export function translateMessage(lang: string, text: string): string {
  const d = DICT[lang]; if (!d || d[text]) return d?.[text] ?? text;
  for (const p of PATTERNS[lang]) { const m = p.match.exec(text); if (m) return p.text.replace(/\{(\d)\}/g, (_, i) => d[m[+i]] ?? m[+i]); }
  return text;
}
