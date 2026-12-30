import { fmtDay } from "./format";

/* Names for a whole graduation: read from a pasted list, checked, and put on the certificates. No database here, so it works in the browser. */

export type Graduate = { key: string; id?: string; on: boolean; name: string; cls: string; no: string; born: string; joined: string; session: string; photo?: string };
export type NameNote = "twice" | "caps" | "small" | "odd";
export const MOST_NAMES = 600;

const HEADING = /^(no\.?|s\s*\/\s*n\.?|#|((first|last|full|sur|other|middle|pupil'?s?|student'?s?|learner'?s?)\s*)?names?|names? of (the )?(pupil|student|learner)s?)$/i;
/** One name from each line of a list copied from Excel, Word or WhatsApp. Numbers, bullets and headings are left out. */
export function readNames(text: string): string[] {
  return text.replace(/[\u200b-\u200f\u2060\ufeff]/g, "").replace(/\u00a0/g, " ").split(/\r?\n/).flatMap((line) => {
    const cells = line.replace(/^\s*\[\d[^\]]*\]\s*[^:]{1,60}:\s*/, "").split("\t").map((x) => x.replace(/[*_~"]/g, "").replace(/\s+/g, " ").trim()).filter((x) => x && !/^\d+[.)]?$/.test(x));
    if (!cells.length || cells.every((x) => HEADING.test(x))) return [];
    const name = cells.join(" ").replace(/^[-\u2022\u2013\u2014\u00b7\u2713\u2714\u25cf\u25aa]+\s*/, "").replace(/^\(?\d{1,4}(\s*[.):\-\u2013]\s*|\s+)/, "").replace(/[,;.\s]+$/, "").trim();
    return name && !HEADING.test(name) ? [name.slice(0, 80)] : [];
  });
}

const LITTLE = new Set(["wa", "de", "van", "der", "den", "da", "do", "dos", "di", "du", "la", "le", "von", "bin", "binti", "al", "el", "ya", "of"]);
const ROMAN = /^(II|III|IV|VI|VII|VIII)$/; const shout = (x: string) => x === x.toUpperCase() && x !== x.toLowerCase();
const loud = (w: string) => shout(w) && w.replace(/[^\p{L}]/gu, "").length > 2 && !ROMAN.test(w) && !w.includes(".");
const quiet = (w: string) => /^\p{Ll}/u.test(w) && !LITTLE.has(w);
const allLoud = (name: string) => shout(name) && name.replace(/[^\p{L}]/gu, "").length > 3;
/** A capital at the start of each name. Ng'andu stays Ng'andu and O'Brien stays O'Brien. */
const nice = (w: string) => w.toLowerCase().replace(/^\p{L}|(?<=[-.])\p{L}|(?<=^\p{L}['\u2019])\p{L}/gu, (x) => x.toUpperCase());
/** Puts right only the words written in all capitals or all small letters, so McDonald and T.J. are left alone. */
export const fixName = (name: string) => { const all = allLoud(name); return name.trim().split(/\s+/).map((w) => ((all ? !ROMAN.test(w) && !w.includes(".") : loud(w)) || quiet(w) ? nice(w) : w)).join(" "); };

const same = (name: string) => name.toLowerCase().replace(/[^\p{L}\s]/gu, "").split(/\s+/).filter(Boolean).sort().join(" ");
/** What to look at again before printing. Only names that are ticked are compared with each other. */
export function checkNames(list: Pick<Graduate, "key" | "name" | "on">[]): Map<string, NameNote[]> {
  const seen = new Map<string, number>(); for (const x of list) if (x.on && same(x.name)) seen.set(same(x.name), (seen.get(same(x.name)) ?? 0) + 1);
  return new Map(list.filter((x) => x.on).flatMap((x) => {
    const words = x.name.trim().split(/\s+/); const notes: NameNote[] = [];
    if ((seen.get(same(x.name)) ?? 0) > 1) notes.push("twice"); if (allLoud(x.name) || words.some(loud)) notes.push("caps"); if (words.some(quiet)) notes.push("small"); if (!x.name.trim() || /[\d,;:/\\()@]/.test(x.name) || words.length < 2) notes.push("odd");
    return notes.length ? [[x.key, notes] as const] : [];
  }));
}

/** What {name} and the other words stand for on one certificate. Someone who isn't registered has no admission number, so no certificate number either. */
export const gradVars = (x: Graduate, day: string, school: string, lang: string): Record<string, string> => ({ name: x.name.trim(), class: x.cls, admission_no: x.no, serial: x.no && `${day.slice(0, 4)}/${x.no}`, school, date: fmtDay(day, lang), session: x.session, born: x.born && fmtDay(x.born, lang), joined: x.joined && fmtDay(x.joined, lang) });
/** Words in the wording that would be left empty for some of these people. */
export function emptyWords(body: string, list: Graduate[]) { const of: Record<string, (x: Graduate) => string> = { class: (x) => x.cls, admission_no: (x) => x.no, born: (x) => x.born, joined: (x) => x.joined, session: (x) => x.session }; return Object.keys(of).filter((k) => body.includes(`{${k}}`)).flatMap((k) => { const n = list.filter((x) => !of[k](x)).length; return n ? [{ word: k, n }] : []; }); }
