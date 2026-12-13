import Link from "next/link";
import type { ReactNode } from "react";
import { TONE } from "@/lib/resources";

export function Head({ title, children, back, backLabel }: { title: string; children?: ReactNode; back?: string; backLabel?: string }) {
  return <div className="row between page-head"><div>{back && <p className="small no-print"><Link href={back}>← {backLabel}</Link></p>}<h1>{title}</h1></div><div className="row no-print">{children}</div></div>;
}
export const Badge = ({ value, children }: { value: string; children: ReactNode }) => <span className={`badge ${TONE[value] ?? ""}`}>{children}</span>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;

export function Field({ label, children, hint, wide, required, id }: { label: string; children: ReactNode; hint?: string; wide?: boolean; required?: boolean; id?: string }) {
  return <div className={wide ? "wide" : undefined}><label htmlFor={id}>{label}{required && <span className="req" aria-hidden> *</span>}</label>{children}{hint && <p className="hint">{hint}</p>}</div>;
}
export const Input = ({ label, hint, wide, ...p }: { label: string; hint?: string; wide?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) => <Field label={label} hint={hint} wide={wide} required={p.required} id={p.id ?? `f-${p.name}`}><input id={`f-${p.name}`} {...p} /></Field>;
export const Area = ({ label, hint, wide = true, ...p }: { label: string; hint?: string; wide?: boolean } & React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <Field label={label} hint={hint} wide={wide} required={p.required} id={`f-${p.name}`}><textarea id={`f-${p.name}`} {...p} /></Field>;
export function Select({ label, hint, wide, options, blank, ...p }: { label: string; hint?: string; wide?: boolean; blank?: string; options: { id: string; label: string }[] | Record<string, string> } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  const list = Array.isArray(options) ? options : Object.entries(options).map(([id, l]) => ({ id, label: l }));
  return <Field label={label} hint={hint} wide={wide} required={p.required} id={`f-${p.name}`}><select id={`f-${p.name}`} {...p}>{blank !== undefined && <option value="">{blank}</option>}{list.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></Field>;
}
export function Table({ head, rows, foot, empty }: { head: (string | { num: string })[]; rows: ReactNode[][]; foot?: ReactNode[]; empty?: ReactNode }) {
  if (!rows.length) return <Empty>{empty ?? "Nothing here yet."}</Empty>;
  const num = (i: number) => (typeof head[i] === "object" ? "num" : undefined);
  return <div className="scroll"><table><thead><tr>{head.map((h, i) => <th key={i} className={num(i)}>{typeof h === "object" ? h.num : h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k} className={num(k)}>{c}</td>)}</tr>)}</tbody>{foot && <tfoot><tr>{foot.map((c, k) => <td key={k} className={num(k)}>{c}</td>)}</tr></tfoot>}</table></div>;
}
export function Letterhead({ school, children }: { school: { name: string; logoId: string | null; address: string | null; city: string | null; phone: string | null; email: string; motto: string | null }; children?: ReactNode }) {
  return <div className="letterhead">{school.logoId && <img src={`/files/${school.logoId}`} alt="" />}<div style={{ flex: 1 }}><h2>{school.name}</h2>{school.motto && <p className="small"><i>{school.motto}</i></p>}<p className="small muted">{[school.address, school.city, school.phone, school.email].filter(Boolean).join(" · ")}</p></div>{children}</div>;
}
/** Graduation cap used until a school uploads its own logo. */
export const Cap = ({ size = 44 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden style={{ opacity: 1 }}><path d="M24 9 3 18.5 24 28l21-9.500L24 9Z" fill="#37b27c" /><path d="M12 25v8.500c0 3 5.500 6 12 6s12-3 12-6V25l-12 5.500L12 25Z" fill="currentColor" /><path d="M41.500 20v12" stroke="#f0b440" strokeWidth="2.400" strokeLinecap="round" /><circle cx="41.500" cy="34" r="2.600" fill="#f0b440" /></svg>;
