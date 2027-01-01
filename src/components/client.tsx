"use client";
import { Fragment, createContext, startTransition, useActionState, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { Menu, Printer, X } from "lucide-react";
import type { FormState } from "@/lib/core";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;
const Pending = createContext(false);

/** Form that keeps what was typed when there is a problem, and shows the result in place. */
/* The few words this file shows by itself, always after a click, so the page language is known. */
const WORDS: Record<string, Record<string, string>> = {
  fr: { "Write this down now. The password is shown only once and must be changed at first sign-in.": "Notez ceci maintenant. Le mot de passe n'est affiché qu'une fois et devra être changé à la première connexion.", Login: "Identifiant", Password: "Mot de passe", "Choose your school": "Choisissez votre école", "Nothing found": "Aucun résultat" },
  sw: { "Write this down now. The password is shown only once and must be changed at first sign-in.": "Andika hii sasa. Nenosiri linaonyeshwa mara moja tu na lazima libadilishwe mtu akiingia mara ya kwanza.", Login: "Kitambulisho cha kuingia", Password: "Nenosiri", "Choose your school": "Chagua shule yako", "Nothing found": "Hakuna kilichopatikana" },
};
const word = (text: string) => WORDS[typeof document === "undefined" ? "en" : document.documentElement.lang]?.[text] ?? text;

export function ActionForm({ action, children, className = "stack", confirm: ask, resetOnOk, style }: { action: Action; children: ReactNode; className?: string; confirm?: string; resetOnOk?: boolean; style?: React.CSSProperties }) {
  const [state, dispatch, pending] = useActionState(action, null); const [round, setRound] = useState(0);
  const msg = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state?.ok && resetOnOk) setRound((n) => n + 1); // rebuilds the fields empty and keeps the message
    if (state?.error || state?.secret) msg.current?.scrollIntoView({ block: "nearest" });
  }, [state, resetOnOk]);
  return (
    <form className={className} style={style} onSubmit={(e) => {
      e.preventDefault(); if (pending || (ask && !window.confirm(ask))) return;
      const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter); startTransition(() => dispatch(data));
    }}>
      <Pending value={pending}><Fragment key={round}>{children}</Fragment></Pending>
      <div ref={msg} aria-live="polite" style={{ display: state ? undefined : "none" }}>
        {state?.error && <p className="note bad">{state.error}</p>}
        {state?.ok && <p className="note good">{state.ok}</p>}
        {state?.secret && <div className="note good stack-s" style={{ marginTop: ".5rem" }}>
          <p>{word("Write this down now. The password is shown only once and must be changed at first sign-in.")}</p>
          <p>{word("Login")}: <b>{state.secret.login}</b><br />{word("Password")}: <b>{state.secret.password}</b></p>
        </div>}
        {state?.choose && <fieldset className="stack-s" style={{ border: 0, padding: 0, margin: 0 }}><legend className="label">{word("Choose your school")}</legend>
          {state.choose.map((c) => <label key={c.id} className="check"><input type="radio" name="school" value={c.id} required /> {c.name}</label>)}</fieldset>}
      </div>
    </form>
  );
}
export function Submit({ children, className = "btn primary", name, value }: { children: ReactNode; className?: string; name?: string; value?: string }) {
  const pending = useContext(Pending);
  return <button className={className} disabled={pending} aria-busy={pending} name={name} value={value}>{children}</button>;
}

/** Type to search a long list (students, parents, books). */
export function Picker({ name, kind, value, label, required, placeholder = "Type a name to search", inputId }: { name: string; kind: string; value?: string; label?: string; required?: boolean; placeholder?: string; inputId?: string }) {
  const [text, setText] = useState(label ?? ""); const [id, setId] = useState(value ?? "");
  const [items, setItems] = useState<{ id: string; label: string }[] | null>(null); const [at, setAt] = useState(0);
  const listId = useId(); const timer = useRef<ReturnType<typeof setTimeout>>(undefined); const seq = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.setCustomValidity(required && !id ? "Choose one from the list." : ""); }, [id, required]);
  const search = (q: string) => {
    clearTimeout(timer.current); const n = ++seq.current;
    timer.current = setTimeout(async () => {
      const r = await fetch(`/app/lookup?kind=${kind}&q=${encodeURIComponent(q)}`).catch(() => null);
      if (n === seq.current) { setItems(r?.ok ? await r.json() : []); setAt(0); }
    }, 180);
  };
  const choose = (o: { id: string; label: string }) => { setId(o.id); setText(o.label); setItems(null); };
  return (
    <div className="picker">
      <input type="hidden" name={name} value={id} />
      <input ref={input} id={inputId} value={text} placeholder={placeholder} autoComplete="off" role="combobox" aria-expanded={!!items} aria-controls={listId} aria-activedescendant={items?.length ? `${listId}-${at}` : undefined}
        onFocus={() => !id && search(text)} onBlur={() => setTimeout(() => setItems(null), 150)}
        onChange={(e) => { setText(e.target.value); setId(""); search(e.target.value); }}
        onKeyDown={(e) => {
          if (!items) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(a + 1, items.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(a - 1, 0)); }
          if (e.key === "Enter" && items[at]) { e.preventDefault(); choose(items[at]); }
          if (e.key === "Escape") setItems(null);
        }} />
      {items && <ul id={listId} role="listbox">
        {items.map((o, i) => <li key={o.id} id={`${listId}-${i}`} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); choose(o); }}>{o.label}</li>)}
        {!items.length && <li className="muted" aria-disabled>{word("Nothing found")}</li>}
      </ul>}
    </div>
  );
}

export function SideFrame({ children, label }: { children: ReactNode; label: string }) {
  const [open, setOpen] = useState(false); const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  return <>
    <button className="icon-btn burger" style={{ position: "fixed", top: 10, left: 10, zIndex: open ? 41 : 12, color: open ? "#fff" : undefined }} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
    <button className={`veil ${open ? "open" : ""}`} aria-label={label} tabIndex={-1} onClick={() => setOpen(false)} />
    <aside className={`side ${open ? "open" : ""}`}>{children}</aside>
  </>;
}
export function NavLink({ href, exact, children }: { href: string; exact?: boolean; children: ReactNode }) {
  const path = usePathname(); const on = exact ? path === href : path === href || path.startsWith(`${href}/`);
  return <Link href={href} prefetch={false} aria-current={on ? "page" : undefined}>{children}</Link>;
}
export function NavGroup({ hrefs, summary, children }: { hrefs: string[]; summary: ReactNode; children: ReactNode }) {
  const path = usePathname(); const here = hrefs.some((h) => path === h || path.startsWith(`${h}/`)); const [open, setOpen] = useState(here);
  useEffect(() => { if (here) setOpen(true); }, [here]);
  return <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}><summary>{summary}</summary>{children}</details>;
}
/** `homes`: the address of this page in each language, where it has one. */
export function LangSelect({ value, options, label, homes }: { value: string; options: Record<string, string>; label: string; homes?: Record<string, string> }) {
  const router = useRouter();
  return <select aria-label={label} defaultValue={value} onChange={(e) => { document.cookie = `lang=${e.target.value};path=/;max-age=31536000;samesite=lax`; if (homes?.[e.target.value]) router.push(homes[e.target.value]); router.refresh(); }}>{Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>;
}
/** Filter bar: changing a dropdown applies it straight away. */
export function AutoForm({ children, className = "filters" }: { children: ReactNode; className?: string }) {
  return <form method="get" className={className} onChange={(e) => {
    const el = e.target as unknown as HTMLInputElement;
    if (el.tagName === "SELECT" || ((el.type === "date" || el.type === "month") && el.value)) e.currentTarget.requestSubmit();
  }}>{children}</form>;
}
export function PrintButton({ children }: { children: ReactNode }) {
  return <button type="button" className="btn" onClick={() => window.print()}><Printer size={17} /> {children}</button>;
}
export function MarkAll({ value, children }: { value: string; children: ReactNode }) {
  return <button type="button" className="btn slim" onClick={(e) => e.currentTarget.closest("form")?.querySelectorAll<HTMLInputElement>(`input[type=radio][value=${value}]`).forEach((r) => { r.checked = true; })}>{children}</button>;
}
export function CheckAll({ label }: { label: string }) {
  return <input type="checkbox" aria-label={label} onChange={(e) => e.currentTarget.closest("form")?.querySelectorAll<HTMLInputElement>("input[type=checkbox][name=pick]").forEach((r) => { r.checked = e.currentTarget.checked; })} />;
}
/** Online exam countdown. Sends the paper when time is up; the server checks the time as well. */
export function Countdown({ until, label }: { until: number; label: string }) {
  const [left, setLeft] = useState<number | null>(null); const el = useRef<HTMLParagraphElement>(null); const sent = useRef(false);
  useEffect(() => {
    const tick = () => { const s = Math.max(0, Math.round((until - Date.now()) / 1000)); setLeft(s); if (!s && !sent.current) { sent.current = true; const form = el.current?.closest("form"); if (form) { form.noValidate = true; form.requestSubmit(); } } };
    tick(); const i = setInterval(tick, 1000); return () => clearInterval(i);
  }, [until]);
  return <p ref={el} className={`note ${left !== null && left < 60 ? "bad" : "warn"}`} style={{ position: "sticky", top: 68, zIndex: 5 }} role="timer">{label}: <b>{left === null ? "…" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}</b></p>;
}

/** Grouped columns with one scale, hover details and a table behind a toggle. */
export function Columns({ labels, series, format, caption, tableLabel }: { labels: string[]; series: { name: string; color: string; values: number[] }[]; format?: { currency?: string; suffix?: string }; caption: string; tableLabel: string }) {
  const [at, setAt] = useState<number | null>(null);
  const W = 640, H = 250, L = 52, B = 26, T = 12; const top = Math.max(1, ...series.flatMap((s) => s.values));
  const pow = 10 ** Math.floor(Math.log10(top)); const step = [1, 2, 2.5, 5, 10].map((m) => (m * pow) / 2).find((x) => x * 4 >= top && (top > 8 || Number.isInteger(x))) ?? pow * 5; const max = step * 4;
  const slot = (W - L) / labels.length; const bar = Math.min(24, (slot * 0.62) / series.length); const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const compact = (v: number) => new Intl.NumberFormat("en", max >= 10000 ? { notation: "compact" } : {}).format(v);
  const show = (v: number) => `${format?.currency ? `${format.currency} ` : ""}${new Intl.NumberFormat("en").format(v)}${format?.suffix ?? ""}`;
  return (
    <figure style={{ margin: 0 }} className="stack-s">
      {series.length > 1 && <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>}
      <div className="chart" onMouseLeave={() => setAt(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={caption}>
          {[0, 1, 2, 3, 4].map((i) => <g key={i}><line x1={L} x2={W} y1={y(step * i)} y2={y(step * i)} stroke="#e4e8ee" /><text x={L - 8} y={y(step * i) + 4} textAnchor="end">{compact(step * i)}</text></g>)}
          {labels.map((l, i) => { const x0 = L + slot * i + (slot - bar * series.length - 2 * (series.length - 1)) / 2; return <g key={i} tabIndex={0} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} aria-label={`${l}: ${series.map((s) => `${s.name} ${show(s.values[i])}`).join(", ")}`} style={{ outline: "none" }}>
            <rect x={L + slot * i} y={T} width={slot} height={H - T - B} fill={at === i ? "#18212f0a" : "transparent"} />
            {series.map((s, k) => { const h = y(0) - y(s.values[i]); const x = x0 + k * (bar + 2); const r = Math.min(4, h, bar / 2); return h > 0 && <path key={k} fill={s.color} d={`M${x},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${bar - 2 * r}q${r},0 ${r},${r}v${h - r}z`} />; })}
            <text x={L + slot * (i + .5)} y={H - 8} textAnchor="middle">{l}</text></g>; })}
        </svg>
        {at !== null && <div className="tip" style={{ left: `${Math.min(84, Math.max(16, ((L + slot * (at + .5)) / W) * 100))}%`, top: `${(y(Math.max(...series.map((s) => s.values[at]))) / H) * 100}%` }}><b>{labels[at]}</b>{series.map((s) => <div key={s.name}>{s.name}: {show(s.values[at])}</div>)}</div>}
      </div>
      <details className="small"><summary className="muted" style={{ cursor: "pointer" }}>{tableLabel}</summary><div className="scroll"><table><thead><tr><th />{series.map((s) => <th key={s.name} className="num">{s.name}</th>)}</tr></thead><tbody>{labels.map((l, i) => <tr key={i}><td>{l}</td>{series.map((s) => <td key={s.name} className="num">{show(s.values[i])}</td>)}</tr>)}</tbody></table></div></details>
    </figure>
  );
}

type Choice = { id: string; label: string; parentId?: string | null; name?: string };
/** A department and, inside it, a position. Positions of other departments are not offered. */
export function PlaceFields({ departments, positions, department, position, names = ["departmentId", "positionId"], words, required, compact }: {
  departments: Choice[]; positions: Choice[]; department?: string | null; position?: string | null; names?: [string, string]; required?: boolean; compact?: string;
  words: { department: string; position: string; choose: string; first: string; hint?: string };
}) {
  const [dep, setDep] = useState(department ?? ""); const [pos, setPos] = useState(position ?? "");
  const fits = (p: Choice, d: string) => !p.parentId || p.parentId === d; const list = dep ? positions.filter((p) => fits(p, dep)) : [];
  const change = (d: string) => { setDep(d); const p = positions.find((x) => x.id === pos); if (!p || !fits(p, d)) setPos(""); };
  const a = <select id={`f-${names[0]}`} name={names[0]} value={dep} required={required} aria-label={compact && `${compact}: ${words.department}`} onChange={(e) => change(e.target.value)}><option value="">{words.choose}</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select>;
  const b = <select id={`f-${names[1]}`} name={names[1]} value={pos} required={required} aria-label={compact && `${compact}: ${words.position}`} onChange={(e) => setPos(e.target.value)}><option value="">{dep ? words.choose : words.first}</option>{list.map((p) => <option key={p.id} value={p.id}>{p.name ?? p.label}</option>)}</select>;
  if (compact) return <><td>{a}</td><td>{b}</td></>;
  const star = required && <span className="req" aria-hidden> *</span>;
  return <><div><label htmlFor={`f-${names[0]}`}>{words.department}{star}</label>{a}</div><div><label htmlFor={`f-${names[1]}`}>{words.position}{star}</label>{b}{words.hint && <p className="hint">{words.hint}</p>}</div></>;
}

/** A list that follows another one in the same form, such as the sections of the chosen class. */
export function ChildSelect({ id, name, follows, options, value, required, blank, first }: { id: string; name: string; follows: string; options: Choice[]; value?: string; required?: boolean; blank: string; first: string }) {
  const me = useRef<HTMLSelectElement>(null); const [parent, setParent] = useState<string | null>(null); const [v, setV] = useState(value ?? "");
  useEffect(() => {
    const form = me.current?.form; const read = () => (form?.elements.namedItem(follows) as HTMLSelectElement | null)?.value ?? "";
    setParent(read()); const on = (e: Event) => { if ((e.target as HTMLSelectElement).name === follows) setParent(read()); };
    form?.addEventListener("change", on); return () => form?.removeEventListener("change", on);
  }, [follows]);
  const list = parent === null ? options : options.filter((o) => !o.parentId || o.parentId === parent);
  useEffect(() => { if (parent !== null && v && !list.some((o) => o.id === v)) setV(""); }, [parent]); // eslint-disable-line react-hooks/exhaustive-deps
  return <select ref={me} id={id} name={name} value={v} required={required} onChange={(e) => setV(e.target.value)}><option value="">{parent === "" ? first : blank}</option>{list.map((o) => <option key={o.id} value={o.id}>{parent === null ? o.label : o.name ?? o.label}</option>)}</select>;
}
