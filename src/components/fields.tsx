import { ChildSelect, Picker } from "./client";
import { Area, Badge, Field as Wrap, Input, Select } from "./ui";
import type { Field } from "@/lib/resources";
import type { Labels } from "@/lib/engine";
import type { T } from "@/lib/i18n";
import { REFS } from "@/lib/resources";
import { fmtDay, fmtMoney, fmtTime } from "@/lib/format";

export function FieldInput({ f, row, labels, options, t, today, currency, follows }: { follows?: string; f: Field; row: any; labels: Labels; options: Record<string, { id: string; label: string }[]>; t: T; today: string; currency: string }) {
  const value = row?.[f.name] ?? (row?.id ? "" : f.def === "today" ? today : f.def ?? "");
  const p = { name: f.name, required: f.required, hint: f.hint && t(f.hint), label: t(f.label) };
  switch (f.type) {
    case "long": return <Area {...p} defaultValue={value} />;
    case "bool": return <label className="check"><input type="checkbox" name={f.name} defaultChecked={!!value} /> {p.label}</label>;
    case "select": return <Select {...p} options={Object.fromEntries(Object.entries(f.options!).map(([k, v]) => [k, t(v)]))} defaultValue={value} blank={f.required && value ? undefined : t("Choose")} />;
    case "ref": {
      if (REFS[f.ref!].big) return <Wrap label={p.label} hint={p.hint} required={f.required} id={`f-${f.name}`}><Picker inputId={`f-${f.name}`} name={f.name} kind={f.ref!} value={value} label={labels[value]} required={f.required} placeholder={t("Type a name to search")} /></Wrap>;
      if (follows) return <Wrap label={p.label} hint={p.hint} required={f.required} id={`f-${f.name}`}><ChildSelect id={`f-${f.name}`} name={f.name} follows={follows} options={options[f.ref!] ?? []} value={value} required={f.required} blank={t("Choose")} first={t("Choose the one above first")} /></Wrap>;
      const list = options[f.ref!] ?? []; // keep a choice that is no longer offered, such as a teacher who left
      return <Select {...p} options={value && !list.some((o) => o.id === value) && labels[value] ? [{ id: value, label: labels[value] }, ...list] : list} defaultValue={value} blank={t("Choose")} />;
    }
    case "file": case "image": return <Wrap label={p.label} hint={`${p.hint ? `${p.hint}. ` : ""}${t("Up to 4 MB")}`} id={`f-${f.name}`}>
      <input id={`f-${f.name}`} type="file" name={f.name} accept={f.type === "image" ? "image/png,image/jpeg,image/webp,image/gif" : undefined} />
      {row?.[f.name] && <label className="check"><input type="checkbox" name={`${f.name}__clear`} /> {t("Remove the current file")}</label>}</Wrap>;
    case "int": return <Input {...p} type="number" step="1" min={f.min} max={f.max} defaultValue={value} />;
    case "money": return <Input {...p} label={`${p.label} (${currency})`} type="number" step="0.01" min={f.min} max={f.max} inputMode="decimal" defaultValue={value} />;
    case "time": return <Input {...p} type="time" defaultValue={fmtTime(String(value))} />;
    case "text": return <Input {...p} defaultValue={value} maxLength={300} />;
    default: return <Input {...p} type={f.type} defaultValue={value} />;
  }
}
export function FieldValue({ f, row, labels, t, lang, currency, compact }: { f: Field; row: any; labels: Labels; t: T; lang: string; currency: string; compact?: boolean }) {
  const v = row[f.name];
  if (f.type === "bool") return v ? <Badge value="good">{t("Yes")}</Badge> : <span className="muted">{t("No")}</span>;
  if (v === null || v === undefined || v === "") return <span className="muted">{compact ? "" : t("Not set")}</span>;
  switch (f.type) {
    case "money": return fmtMoney(v, currency);
    case "date": return <span style={{ whiteSpace: "nowrap" }}>{fmtDay(v, lang)}</span>;
    case "time": return fmtTime(v);
    case "select": return f.name === "status" || f.name === "kind" || f.name === "condition" ? <Badge value={v}>{t(f.options![v] ?? v)}</Badge> : t(f.options![v] ?? v);
    case "ref": return labels[v] ?? "";
    case "image": return <img className="photo" src={`/files/${v}`} alt="" />;
    case "file": return <a href={`/files/${v}`} target="_blank" rel="noreferrer">{t("Open file")}</a>;
    case "url": return <a href={v} target="_blank" rel="noreferrer noopener">{compact ? t("Open link") : v}</a>;
    case "email": return <a href={`mailto:${v}`}>{v}</a>;
    case "tel": return <a href={`tel:${v}`} style={{ whiteSpace: "nowrap" }}>{v}</a>;
    case "long": return <span className={compact ? "clip" : "pre"}>{v}</span>;
    default: return <>{v}</>;
  }
}
