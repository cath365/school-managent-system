"use client";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, Share2, RotateCcw, ImagePlus, X } from "lucide-react";
import { drawPoster, fontsReady, mix, seedOf, type PosterInput, type PosterPhoto } from "./poster-draw";
import { POSTER_ICONS, type PosterIcon } from "@/lib/poster-icons";
import { OCCASIONS, POSTERS, POSTER_LAYOUTS, POSTER_PALETTES, POSTER_SIZES, POSTER_TYPES, fillWording, type Palette, type PosterDraft, type PosterSize, type PosterTemplate } from "@/lib/posters";
import { ownColor } from "@/lib/papers";
import "./posters.css";

type Named = Record<string, string>;
export type PosterSchool = { name: string; motto: string; logo: string | null; contact: string; key: string; year: number };
export type PosterWords = { occasions: Named; groups: Named; layouts: Named; palettes: Named; types: Named; sizes: Named; hints: Named; t: Named };
type Img = PosterPhoto["img"];

const paletteOf = (d: Pick<PosterDraft, "palette" | "own">): Palette => {
  if (d.palette === "own" && d.own && /^#[0-9a-f]{6}$/i.test(d.own)) { const c = ownColor(d.own.toLowerCase()); const base = POSTER_PALETTES.navy; return { ...base, main: c.main, deep: c.deep, paper: mix(c.tint, "#ffffff", 0.6), ink: mix(c.deep, "#000000", 0.4), more: [base.gold, mix(c.main, "#ffffff", 0.35), c.tint, c.main] }; }
  return POSTER_PALETTES[d.palette] ?? POSTER_PALETTES.navy;
};
function draftOf(tp: PosterTemplate, school: PosterSchool, size: PosterSize): PosterDraft {
  const [kicker, title, accent, body, when, where, cta] = fillWording(tp.w, { year: school.year, school: school.name });
  return { template: tp.id, layout: tp.layout, palette: tp.palette, type: tp.type, size, icon: tp.icon, logo: true, kicker, title, accent, body, when, where, cta, contact: school.contact };
}
function inputOf(d: PosterDraft, school: PosterSchool, logo: Img | null, photo: PosterPhoto | null): PosterInput {
  const sz = POSTER_SIZES[d.size] ?? POSTER_SIZES.square;
  return { layout: d.layout, p: paletteOf(d), type: POSTER_TYPES[d.type] ?? POSTER_TYPES.classic, w: sz.w, h: sz.h, seed: seedOf(d.template), icon: d.icon,
    kicker: d.kicker, title: d.title, accent: d.accent, body: d.body, when: d.when, where: d.where, cta: d.cta, contact: d.contact,
    school: school.name, motto: school.motto, logo, showLogo: d.logo, photo };
}
const fileName = (school: string, what: string) => `${`${school} ${what}`.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70) || "poster"}.png`;
const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no picture"))), "image/png"));
async function loadImage(src: string): Promise<Img | null> { try { const i = new Image(); i.src = src; await i.decode(); return i; } catch { return null; } }

/** One small picture in the gallery, drawn once it scrolls into view. */
const Thumb = memo(function Thumb({ input, ready, label, sub, onPick }: { input: PosterInput; ready: boolean; label: string; sub: string; onPick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null); const [seen, setSeen] = useState(false);
  useEffect(() => { const c = ref.current; if (!c) return; const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: "300px" }); io.observe(c); return () => io.disconnect(); }, []);
  useEffect(() => { if (seen && ready && ref.current) drawPoster(ref.current, input, 320 / input.w); }, [seen, ready, input]);
  return <button type="button" className="pz-card" onClick={onPick}><canvas ref={ref} width={320} height={Math.round((320 * input.h) / input.w)} aria-hidden /><b>{label}</b><span>{sub}</span></button>;
});
function IconGlyph({ name }: { name: PosterIcon }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{POSTER_ICONS[name].map(([tag, a], i) => { const T = tag as "path"; return <T key={i} {...(a as object)} />; })}</svg>;
}
const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => <label className="stack-s" style={{ fontWeight: 400, margin: 0 }}><span className="label" style={{ margin: 0 }}>{label}</span>{children}{hint && <span className="hint">{hint}</span>}</label>;

export function PosterStudio({ school, w }: { school: PosterSchool; w: PosterWords }) {
  const t = w.t; const [ready, setReady] = useState(false); const [logo, setLogo] = useState<Img | null>(null);
  const [group, setGroup] = useState(""); const [q, setQ] = useState(""); const [size, setSize] = useState<PosterSize>("square");
  const [draft, setDraft] = useState<PosterDraft | null>(null); const [photo, setPhoto] = useState<(PosterPhoto & { url: string }) | null>(null);
  const [recent, setRecent] = useState<PosterDraft[]>([]); const [busy, setBusy] = useState(""); const [msg, setMsg] = useState("");
  const [canShare, setCanShare] = useState(false); const view = useRef<HTMLCanvasElement>(null); const top = useRef<HTMLDivElement>(null);
  const store = `posters:${school.key}`;

  useEffect(() => { let on = true; fontsReady().then(() => on && setReady(true)); if (school.logo) loadImage(school.logo).then((i) => on && setLogo(i)); return () => { on = false; }; }, [school.logo]);
  useEffect(() => { try { const r = JSON.parse(localStorage.getItem(store) ?? "[]"); if (Array.isArray(r)) setRecent(r.filter((x) => x && typeof x.template === "string" && typeof x.title === "string").slice(0, 8)); } catch { /* nothing kept */ } }, [store]);
  useEffect(() => { try { const f = new File([new Uint8Array([0])], "x.png", { type: "image/png" }); setCanShare(!!navigator.canShare?.({ files: [f] })); } catch { setCanShare(false); } }, []);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  const input = useMemo(() => (draft ? inputOf(draft, school, logo, photo) : null), [draft, school, logo, photo]);
  useEffect(() => { if (!ready || !input || !view.current) return; const id = requestAnimationFrame(() => view.current && drawPoster(view.current, input)); return () => cancelAnimationFrame(id); }, [ready, input]);

  const shown = useMemo(() => { const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return POSTERS.filter((p) => { const o = OCCASIONS.find((x) => x.key === p.occasion)!; if (group && o.group !== group) return false; const hay = `${w.occasions[p.occasion] ?? o.name} ${o.name} ${w.layouts[p.layout] ?? ""} ${p.w[1]}`.toLowerCase(); return words.every((x) => hay.includes(x)); }); }, [group, q, w]);
  const thumbs = useMemo(() => new Map(POSTERS.map((p) => [p.id, inputOf(draftOf(p, school, size), school, logo, null)])), [school, size, logo]);
  const recentInputs = useMemo(() => recent.map((d) => inputOf(d, school, logo, null)), [recent, school, logo]);

  const open = useCallback((d: PosterDraft) => { setDraft(d); setMsg(""); requestAnimationFrame(() => top.current?.scrollIntoView({ block: "start" })); }, []);
  const set = <K extends keyof PosterDraft>(k: K, v: PosterDraft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const remember = (d: PosterDraft) => { const next = [d, ...recent.filter((x) => !(x.template === d.template && x.title === d.title))].slice(0, 8); setRecent(next); try { localStorage.setItem(store, JSON.stringify(next)); } catch { /* full or blocked */ } };
  const occasionName = (id: string) => { const o = OCCASIONS.find((x) => x.key === id.replace(/-\d+$/, "")); return o ? w.occasions[o.key] ?? o.name : ""; };

  async function picture() { const c = document.createElement("canvas"); drawPoster(c, input!); return toBlob(c); }
  async function download() {
    if (!draft || !input) return; setBusy("down"); setMsg("");
    try { const b = await picture(); const url = URL.createObjectURL(b); const a = document.createElement("a"); a.href = url; a.download = fileName(school.name, occasionName(draft.template)); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); remember(draft); setMsg(t.saved); }
    catch { setMsg(t.failed); } finally { setBusy(""); }
  }
  async function share() {
    if (!draft || !input) return; setBusy("share"); setMsg("");
    try { const b = await picture(); const f = new File([b], fileName(school.name, occasionName(draft.template)), { type: "image/png" }); await navigator.share({ files: [f], title: draft.title }); remember(draft); }
    catch (e) { if ((e as Error)?.name !== "AbortError") setMsg(t.failed); } finally { setBusy(""); }
  }
  async function choosePhoto(file: File | undefined) {
    if (!file) return; if (!file.type.startsWith("image/")) { setMsg(t.notPicture); return; }
    const url = URL.createObjectURL(file); const img = await loadImage(url); if (!img) { URL.revokeObjectURL(url); setMsg(t.notPicture); return; }
    setPhoto({ img, url, x: 0.5, y: 0.5, zoom: 1 }); setMsg("");
  }

  if (!draft || !input) return (
    <div className="stack" ref={top}>
      {recent.length > 0 && <section className="stack-s"><h2>{t.recent}</h2><div className="pz-grid">{recent.map((d, i) => <Thumb key={`${d.template}-${i}`} input={recentInputs[i]} ready={ready} label={d.title || occasionName(d.template)} sub={occasionName(d.template)} onPick={() => open({ ...d, contact: d.contact ?? school.contact })} />)}</div></section>}
      <section className="stack-s">
        <div className="pz-bar"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} aria-label={t.search} />
          <div className="pz-sizes" role="radiogroup" aria-label={t.size} style={{ flex: "1 1 22rem", maxWidth: "30rem" }}>{(Object.keys(POSTER_SIZES) as PosterSize[]).map((k) => <label key={k}><input type="radio" name="gsize" checked={size === k} onChange={() => setSize(k)} />{w.sizes[k]}<small>{w.hints[k]}</small></label>)}</div></div>
        <div className="pz-chips" role="group" aria-label={t.occasion}>{[["", t.all], ...Object.entries(w.groups)].map(([k, v]) => <button type="button" key={k || "all"} aria-pressed={group === k} onClick={() => setGroup(k)}>{v}</button>)}</div>
        <p className="muted small" aria-live="polite">{shown.length} {t.designs}</p>
      </section>
      {shown.length ? <div className="pz-grid">{shown.map((p) => <Thumb key={p.id} input={thumbs.get(p.id)!} ready={ready} label={w.occasions[p.occasion] ?? p.occasion} sub={w.layouts[p.layout] ?? p.layout} onPick={() => open(draftOf(p, school, size))} />)}</div> : <p className="note">{t.none}</p>}
    </div>
  );

  const tp = POSTERS.find((p) => p.id === draft.template); const hasPhoto = POSTER_LAYOUTS[draft.layout]?.photo;
  return (
    <div className="stack" ref={top}>
      <div className="row between"><button type="button" className="btn slim" onClick={() => { setDraft(null); setMsg(""); }}>← {t.back}</button><span className="muted small">{occasionName(draft.template)}</span></div>
      <div className="pz-edit">
        <div className="stack">
          <section className="card stack"><h2>{t.words}</h2><p className="hint" style={{ marginTop: "-.5rem" }}>{t.wordsHint}</p>
            <Field label={t.kicker}><input value={draft.kicker} maxLength={60} onChange={(e) => set("kicker", e.target.value)} /></Field>
            <Field label={t.title}><textarea rows={2} value={draft.title} maxLength={90} onChange={(e) => set("title", e.target.value)} /></Field>
            <Field label={t.accent}><input value={draft.accent} maxLength={70} onChange={(e) => set("accent", e.target.value)} /></Field>
            <Field label={t.body} hint={t.bodyHint}><textarea rows={4} value={draft.body} maxLength={400} onChange={(e) => set("body", e.target.value)} /></Field>
            <div className="grid-2" style={{ gap: ".8rem" }}><Field label={t.when}><input value={draft.when} maxLength={70} onChange={(e) => set("when", e.target.value)} /></Field><Field label={t.where}><input value={draft.where} maxLength={70} onChange={(e) => set("where", e.target.value)} /></Field></div>
            <Field label={t.cta}><input value={draft.cta} maxLength={40} onChange={(e) => set("cta", e.target.value)} /></Field>
            <Field label={t.contact}><input value={draft.contact} maxLength={120} onChange={(e) => set("contact", e.target.value)} /></Field>
            {tp && <button type="button" className="link small" style={{ justifySelf: "start" }} onClick={() => { const d = draftOf(tp, school, draft.size); setDraft({ ...draft, ...{ kicker: d.kicker, title: d.title, accent: d.accent, body: d.body, when: d.when, where: d.where, cta: d.cta, contact: d.contact } }); }}><RotateCcw size={14} aria-hidden /> {t.reset}</button>}
          </section>
          <section className="card stack"><h2>{t.look}</h2>
            <fieldset className="plain"><legend className="label">{t.size}</legend><div className="pz-sizes">{(Object.keys(POSTER_SIZES) as PosterSize[]).map((k) => <label key={k}><input type="radio" name="size" checked={draft.size === k} onChange={() => set("size", k)} />{w.sizes[k]}<small>{w.hints[k]}</small></label>)}</div></fieldset>
            <div className="grid-2" style={{ gap: ".8rem" }}>
              <Field label={t.design}><select value={draft.layout} onChange={(e) => set("layout", e.target.value)}>{Object.keys(POSTER_LAYOUTS).map((k) => <option key={k} value={k}>{w.layouts[k] ?? k}</option>)}</select></Field>
              <Field label={t.lettering}><select value={draft.type} onChange={(e) => set("type", e.target.value)}>{Object.keys(POSTER_TYPES).map((k) => <option key={k} value={k}>{w.types[k] ?? k}</option>)}</select></Field>
            </div>
            <fieldset className="plain"><legend className="label">{t.colours}</legend>
              <div className="swatches">{Object.entries(POSTER_PALETTES).map(([k, c]) => <label key={k} title={w.palettes[k]}><input type="radio" name="palette" checked={draft.palette === k} onChange={() => set("palette", k)} /><span style={{ background: `linear-gradient(135deg, ${c.main} 55%, ${c.gold} 56%)` }} /><span className="sr">{w.palettes[k]}</span></label>)}</div>
              <label className="pz-own"><input type="color" value={draft.own ?? "#17386b"} onChange={(e) => setDraft((d) => (d ? { ...d, palette: "own", own: e.target.value } : d))} />{t.own}{draft.palette === "own" && <span className="badge">✓</span>}</label>
            </fieldset>
            <label className="check"><input type="checkbox" checked={draft.logo} onChange={(e) => set("logo", e.target.checked)} /> {t.showLogo}</label>
            {!school.logo && draft.logo && <p className="hint" style={{ marginTop: "-.6rem" }}>{t.noLogo}</p>}
            <details><summary className="label" style={{ cursor: "pointer" }}>{t.icon}</summary><div className="pz-icons" style={{ marginTop: ".6rem" }}>{(Object.keys(POSTER_ICONS) as PosterIcon[]).map((k) => <button type="button" key={k} aria-pressed={draft.icon === k} aria-label={k} title={k} onClick={() => set("icon", k)}><IconGlyph name={k} /></button>)}</div></details>
          </section>
          <section className="card stack"><h2>{t.photo}</h2><p className="hint" style={{ marginTop: "-.5rem" }}>{hasPhoto ? t.photoHint : t.photoOther}</p>
            <div className="pz-photo">{photo && <img src={photo.url} alt="" />}
              <label className="btn slim" style={{ margin: 0 }}><ImagePlus size={16} aria-hidden /> {photo ? t.changePhoto : t.addPhoto}<input type="file" accept="image/*" className="sr" onChange={(e) => { choosePhoto(e.target.files?.[0]); e.target.value = ""; }} /></label>
              {photo && <button type="button" className="btn slim" onClick={() => setPhoto(null)}><X size={16} aria-hidden /> {t.removePhoto}</button>}</div>
            {photo && <div className="pz-range">
              <label htmlFor="pz-zoom">{t.zoom}</label><input id="pz-zoom" type="range" min={1} max={3} step={0.05} value={photo.zoom} onChange={(e) => setPhoto({ ...photo, zoom: Number(e.target.value) })} />
              <label htmlFor="pz-x">{t.across}</label><input id="pz-x" type="range" min={0} max={1} step={0.01} value={photo.x} onChange={(e) => setPhoto({ ...photo, x: Number(e.target.value) })} />
              <label htmlFor="pz-y">{t.down}</label><input id="pz-y" type="range" min={0} max={1} step={0.01} value={photo.y} onChange={(e) => setPhoto({ ...photo, y: Number(e.target.value) })} /></div>}
            <p className="hint" style={{ margin: 0 }}>{t.private}</p>
          </section>
        </div>
        <div className="pz-view">
          <canvas ref={view} width={input.w} height={input.h} role="img" aria-label={`${draft.kicker} ${draft.title}`.trim()} />
          {!ready && <p className="muted small">{t.loading}</p>}
          <div className="row" style={{ flexWrap: "wrap" }}>
            <button type="button" className="btn primary" onClick={download} disabled={!!busy || !ready} aria-busy={busy === "down"}><Download size={18} aria-hidden /> {t.download}</button>
            {canShare && <button type="button" className="btn" onClick={share} disabled={!!busy || !ready} aria-busy={busy === "share"}><Share2 size={18} aria-hidden /> {t.share}</button>}
            <span className="muted small">{input.w} × {input.h}</span>
          </div>
          <p aria-live="polite" className={msg === t.saved ? "note good" : msg ? "note bad" : "sr"}>{msg}</p>
          <p className="hint" style={{ margin: 0 }}>{t.how}</p>
        </div>
      </div>
    </div>
  );
}
