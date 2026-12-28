/* Reading an uploaded list: a CSV file, or the first sheet of an Excel workbook (.xlsx). Needs no package: an .xlsx file is a zip of XML files. */
import { inflateRawSync } from "node:zlib";
import { parseCsv } from "./csv";

export class SheetError extends Error {}
const LIMIT = 30_000_000; // the most one file inside the workbook may unpack to

/** The files inside a zip, unpacked only when asked for. */
function zip(buf: Buffer) {
  let end = buf.length - 22; while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new SheetError("bad");
  const files = new Map<string, () => Buffer>(); let p = buf.readUInt32LE(end + 16);
  for (let i = buf.readUInt16LE(end + 10); i > 0 && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; i--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    files.set(name, () => {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28); const data = buf.subarray(start, start + size);
      if (method === 0) return data; if (method !== 8) throw new SheetError("bad");
      return inflateRawSync(data, { maxOutputLength: LIMIT });
    });
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return (name: string) => { const f = files.get(name); return f ? f().toString("utf8") : null; };
}

/** Tags may carry a namespace prefix, such as <x:c>, in files from some programs. */
const tag = (name: string, flags = "g") => new RegExp(`<(?:\\w+:)?${name}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/(?:\\w+:)?${name}>)`, flags);
const unescape = (x: string) => x.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()]);
/** The text of a cell or shared string: every <t> in it, leaving out the small pronunciation guides some languages add. */
const text = (xml: string) => [...xml.replace(tag("rPh"), "").matchAll(tag("t"))].map((m) => unescape(m[2] ?? "")).join("");
const column = (ref: string) => [...ref.replace(/\d+$/, "").toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** The first sheet of an .xlsx workbook as rows of text. Numbers come as written in the file, such as 45123 for a date. */
export function readXlsx(buf: Buffer): string[][] {
  const read = zip(buf); const book = read("xl/workbook.xml"); if (!book) throw new SheetError("bad");
  const id = /<(?:\w+:)?sheet\b[^>]*\br:id="([^"]+)"/.exec(book)?.[1]; const rels = read("xl/_rels/workbook.xml.rels") ?? "";
  const target = id ? [...rels.matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${id}"`))?.match(/Target="([^"]+)"/)?.[1] : undefined;
  const path = target ? (target.startsWith("/") ? target.slice(1) : `xl/${target}`).replace(/\/\.\//g, "/") : "xl/worksheets/sheet1.xml";
  const sheet = read(path) ?? read("xl/worksheets/sheet1.xml"); if (!sheet) throw new SheetError("bad");
  const shared = [...(read("xl/sharedStrings.xml") ?? "").matchAll(tag("si"))].map((m) => text(m[2] ?? ""));
  const rows: string[][] = [];
  for (const r of sheet.matchAll(tag("row"))) {
    const row: string[] = []; let next = 0;
    for (const c of (r[2] ?? "").matchAll(tag("c"))) {
      const attrs = c[1]; const ref = /\br="([A-Z]+\d*)"/i.exec(attrs)?.[1]; const at = ref ? column(ref) : next; next = at + 1;
      if (at > 200) continue; // a stray cell far to the right
      const type = /\bt="(\w+)"/.exec(attrs)?.[1]; const body = c[2] ?? ""; const v = unescape(tag("v", "").exec(body)?.[2] ?? "");
      const value = type === "s" ? shared[+v] ?? "" : type === "inlineStr" ? text(body) : type === "b" ? (v === "1" ? "TRUE" : "FALSE") : type === "e" ? "" : v;
      while (row.length < at) row.push(""); row[at] = value;
    }
    rows.push(row);
  }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

/** The rows of an uploaded CSV or Excel file. Throws SheetError when it is neither. */
export async function readSheet(file: File): Promise<string[][]> {
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    try { return readXlsx(buf); } catch (e) { if (e instanceof SheetError || e instanceof RangeError || (e as { code?: string })?.code?.startsWith("Z_")) throw new SheetError("bad"); throw e; }
  }
  if (/\.(xls|xlsb|ods|numbers)$/i.test(file.name) || buf.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) throw new SheetError("old");
  return parseCsv(buf.toString("utf8"));
}

/** A day written 2015-04-30, or the number Excel keeps a date as (days since 30 December 1899). Anything else is returned as it was, to be checked. */
export function sheetDay(v: string) {
  if (/^\d{4,5}(\.\d+)?$/.test(v) && +v > 3000 && +v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+v) * 86_400_000).toISOString().slice(0, 10);
  return v;
}
/** Excel drops the leading 0 of a phone typed as a number, leaving 971234567. Local numbers have 10 digits, so a 9-digit one gets its 0 back. */
export const sheetPhone = (v: string) => (/^[1-9]\d{8}$/.test(v) ? `0${v}` : v);
