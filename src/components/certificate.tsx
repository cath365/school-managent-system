import { useId, type CSSProperties, type ReactNode } from "react";
import { MARK_LOOKS, MARK_SIZES, METALS, certTemplate, isPremium, markOnly, ownColor, paperColor, wording, type CertOptions } from "@/lib/papers";
import { PREMIUM_ART } from "./certificate-premium";
import { GALLERY_ONE } from "./certificate-gallery";
import { GALLERY_TWO } from "./certificate-gallery-more";
import { GALLERY } from "@/lib/gallery";
import { Tiled } from "./tiled";
import "./papers.css";
import "./certificate-gallery.css";

/* Certificates. Everything is measured against the width of the page, so the same drawing is sharp as a
   small picture on a phone and as a printed A4 sheet. No hooks but useId: works on the server and in the browser. */

export type PaperSchool = { name: string; motto: string | null; logo: string | null; line: string };
export type CertWords = { date: string; stamp: string; whom: string; student: string; number: string; cls: string; born: string; joined: string; session: string; serial: string };
export type CertProps = { template: string; color: string; school: PaperSchool; heading: string; body: string; signs: (string | null | undefined)[]; vars: Record<string, string>; photo?: string | null; w: CertWords; options?: CertOptions | null; sample?: string | null; dateStamp?: ReactNode };

const initials = (n: string) => n.split(/\s+/).filter((x) => /^[A-Za-zÀ-ž]/.test(x)).slice(0, 2).map((x) => x[0].toUpperCase()).join("");
/** The school's logo, faded across the paper like a watermark. Without a logo, the school's initials in a ring. */
export function Watermark({ school, look, size }: { school: PaperSchool; look?: string; size?: string }) {
  const em = (MARK_SIZES[size ?? ""] ?? MARK_SIZES.medium).em; const style = { width: `${em}em`, height: `${em}em`, opacity: (MARK_LOOKS[look ?? ""] ?? MARK_LOOKS.faint).ink } as CSSProperties;
  return school.logo ? <img className="wmark" src={school.logo} alt="" style={style} /> : <span className="wmark mono" style={style} aria-hidden><b style={{ fontSize: `${em * 0.34}em` }}>{initials(school.name)}</b></span>;
}
export const Crest = ({ school, className = "crest" }: { school: PaperSchool; className?: string }) => school.logo ? <img className={className} src={school.logo} alt="" /> : <span className={`${className} mono`} aria-hidden>{initials(school.name)}</span>;
export const paperVars = (color: string) => { const c = paperColor(color); return { "--a": c.main, "--ad": c.deep, "--at": c.tint } as CSSProperties; };

const r2 = (n: number) => Math.round(n * 100) / 100;
const ring = (cx: number, cy: number, n: number, out: number, inn: number) => Array.from({ length: n * 2 }, (_, i) => { const a = (Math.PI * i) / n, r = i % 2 ? inn : out; return `${r2(cx + r * Math.sin(a))},${r2(cy - r * Math.cos(a))}`; }).join(" ");
const star = (cx: number, cy: number, r: number) => ring(cx, cy, 5, r, r * 0.42);

function Gold({ id, metal = "gold" }: { id: string; metal?: string }) {
  const c = (METALS[metal] ?? METALS.gold).stops; return <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">{["0", ".28", ".5", ".72", "1"].map((o, i) => <stop key={o} offset={o} stopColor={c[i]} />)}</linearGradient>;
}
/** A gold seal with ribbon tails. */
export function Seal({ className = "seal", ribbon = true, metal }: { className?: string; ribbon?: boolean; metal?: string }) {
  const g = useId().replace(/\W/g, "");
  return <svg className={className} viewBox="0 0 60 78" aria-hidden><defs><Gold id={g} metal={metal} /></defs>
    {ribbon && <><path d="M18 44 8 75l9-4 6 7 9-30Z" fill="var(--a)" /><path d="M42 44l10 31-9-4-6 7-9-30Z" fill="var(--ad)" /></>}
    <polygon points={ring(30, 30, 28, 29.5, 26)} fill={`url(#${g})`} /><circle cx="30" cy="30" r="22.500" fill="none" stroke="#fff" strokeWidth=".8" opacity=".8" /><circle cx="30" cy="30" r="20.500" fill="var(--a)" /><circle cx="30" cy="30" r="18.600" fill="none" stroke={`url(#${g})`} strokeWidth=".7" />
    <polygon points={star(30, 30, 9.5)} fill={`url(#${g})`} />{Array.from({ length: 16 }, (_, i) => { const a = (i * Math.PI) / 8; return <circle key={i} cx={r2(30 + 15.4 * Math.cos(a))} cy={r2(30 + 15.4 * Math.sin(a))} r=".65" fill="#f3dfa0" />; })}</svg>;
}
/** One corner of scrollwork, drawn for the top left and mirrored for the others. */
const Flourish = ({ stroke }: { stroke: string }) => <g fill="none" stroke={stroke} strokeWidth=".75" strokeLinecap="round"><path d="M0 34C0 14 14 0 34 0M3.500 27C4.500 14.500 14.500 4.500 27 3.500" /><path d="M8 8c7.500-2 13.500 1.500 13 7.500-.5 5-7.500 6-9 2-1-3 2.500-5 4.500-3M8 8c-2 7.500 1.500 13.500 7.500 13 5-.5 6-7.500 2-9-3-1-5 2.500-3 4.500" /><path d="M0 34c4-.5 6-2.500 6.500-6.500C2.500 28 .5 30 0 34ZM34 0c-.5 4-2.500 6-6.500 6.500C28 2.500 30 .5 34 0ZM22 9c4.500-3 9.500-3 13-1-4 2.500-9 3-13 1ZM9 22c-3 4.500-3 9.500-1 13 2.500-4 3-9 1-13Z" fill={stroke} fillOpacity=".25" /><circle cx="8" cy="8" r="1.300" fill={stroke} /></g>;
const corners = (inset: number, W = 297, H = 210) => [`translate(${inset} ${inset})`, `translate(${W - inset} ${inset}) scale(-1 1)`, `translate(${inset} ${H - inset}) scale(1 -1)`, `translate(${W - inset} ${H - inset}) scale(-1 -1)`];

const ART: Record<string, (g: string) => ReactNode> = {
  classic: (g) => <><rect width="297" height="210" fill="#fffdf7" /><rect x="7.500" y="7.500" width="282" height="195" fill="none" stroke="var(--a)" strokeWidth="3" /><rect x="11" y="11" width="275" height="188" fill="none" stroke={`url(#${g})`} strokeWidth="1.100" /><rect x="13.500" y="13.500" width="270" height="183" fill="none" stroke="var(--a)" strokeWidth=".35" />{corners(17).map((t) => <g key={t} transform={t}><Flourish stroke={`url(#${g})`} /></g>)}</>,
  royal: (g) => <><rect width="297" height="210" fill="#fff" /><path d="M0 0h104L0 74Z" fill={`url(#${g})`} /><path d="M0 0h96L0 68Z" fill="var(--a)" /><path d="M0 0h58L0 41Z" fill="var(--ad)" /><path d="M0 82 116 0h3.500L0 85Z" fill={`url(#${g})`} />
    <g transform="translate(297 210) scale(.68) translate(-297 -210)"><path d="M297 210H193l104-74Z" fill={`url(#${g})`} /><path d="M297 210h-96l96-68Z" fill="var(--a)" /><path d="M297 210h-58l58-41Z" fill="var(--ad)" /><path d="M297 128 181 210h-3.500L297 125Z" fill={`url(#${g})`} /></g>
    <path d="M124 8h165v138M208 202H8V92" fill="none" stroke={`url(#${g})`} strokeWidth=".9" /><path d="M130 11h156v131M202 199H11V97" fill="none" stroke="var(--a)" strokeWidth=".3" /></>,
  elegant: (g) => <><rect width="297" height="210" fill="#fff" /><path d="M30 12h237M30 198h237M12 30v150M285 30v150" stroke="var(--a)" strokeWidth=".45" /><path d="M36 15h225M36 195h225M15 36v138M282 36v138" stroke={`url(#${g})`} strokeWidth=".45" />{corners(12).map((t) => <g key={t} transform={t} fill="none"><path d="M0 18h6V6h12V0" stroke="var(--a)" strokeWidth=".45" /><path d="M3 24h6.500V9.500H24V3" stroke={`url(#${g})`} strokeWidth=".45" /><path d="M0 0h4v4H0Z" fill="var(--a)" /><path d="M9.500 14.500a5 5 0 0 1 5-5" stroke={`url(#${g})`} strokeWidth=".45" /></g>)}</>,
  diploma: (g) => { const wave = Array.from({ length: 6 }, (_, k) => Array.from({ length: 13 }, (_, i) => `${i ? "L" : "M"}${r2(i * 0.9)} ${r2(6 + 4.6 * Math.sin((i / 12) * 2 * Math.PI + (k * Math.PI) / 6))}`).join("") + Array.from({ length: 13 }, (_, i) => `${i ? "L" : "M"}${r2(i * 0.9)} ${r2(6 - 4.6 * Math.sin((i / 12) * 2 * Math.PI + (k * Math.PI) / 6))}`).join("")).join("");
    const petal = Array.from({ length: 181 }, (_, i) => { const a = (i * Math.PI) / 90, r = 33 + 13 * Math.cos(9 * a); return `${i ? "L" : "M"}${r2(r * Math.cos(a))} ${r2(r * Math.sin(a))}`; }).join("");
    return <><defs><g id={`${g}t`}><path d={wave} fill="none" stroke="var(--a)" strokeWidth=".22" /></g></defs>
      <rect width="297" height="210" fill="#fdfcf8" /><g transform="translate(148.500 106)" fill="none" stroke="var(--a)" strokeWidth=".18" opacity=".22">{[0, 5, 10, 15, 20, 25, 30, 35].map((x) => <path key={x} d={petal} transform={`rotate(${x}) scale(1.500)`} />)}</g>
      <rect x="9" y="9" width="279" height="192" fill="var(--at)" /><rect x="21" y="21" width="255" height="168" fill="#fdfcf8" />{([["h", 13.5, 9, 21, 9, 255], ["b", 13.5, 189, 21, 189, 255], ["v", 0, 0, -3, 0, 168, "translate(21 24) rotate(90)"], ["w", 0, 0, -3, 0, 168, "translate(288 24) rotate(90)"]] as [string, number, number, number, number, number, string?][]).map(([k, x0, y0, x, y, n, to]) => <Tiled key={k} of={`${g}t`} clip={`${g}${k}`} size={[10.8, 12]} from={[x0, y0]} box={[x, y, n, 12]} to={to} />)}
      <g transform="translate(148.500 106)" fill="none" stroke="var(--a)" strokeWidth=".18" opacity=".2">{[0, 5, 10, 15, 20, 25, 30, 35].map((x) => <path key={x} d={petal} transform={`rotate(${x}) scale(1.500)`} />)}</g>
      <rect x="8" y="8" width="281" height="194" fill="none" stroke="var(--a)" strokeWidth="1.300" /><rect x="21.500" y="21.500" width="254" height="167" fill="none" stroke="var(--a)" strokeWidth=".9" /><rect x="24" y="24" width="249" height="162" fill="none" stroke={`url(#${g})`} strokeWidth=".6" />
      {[[15, 15], [282, 15], [15, 195], [282, 195]].map(([x, y]) => <g key={`${x}-${y}`}><rect x={x - 6.4} y={y - 6.4} width="12.800" height="12.800" fill="var(--a)" /><polygon points={ring(x, y, 8, 5, 2.6)} fill={`url(#${g})`} /></g>)}</>; },
  modern: (g) => <><rect width="297" height="210" fill="#fff" /><rect width="74" height="210" fill="var(--a)" /><path d="M0 150c24-12 50-8 74-26v86H0Z" fill="var(--ad)" /><path d="M0 176c26-8 50-4 74-20v54H0Z" fill="#fff" opacity=".08" /><rect x="74" width="2.200" height="210" fill={`url(#${g})`} /><path d="M297 0v46L251 0Z" fill="var(--at)" /><path d="M297 0v28L269 0Z" fill="var(--a)" /></>,
  award: (g) => { const leaf = (i: number) => { const a = (-68 + i * 17) * (Math.PI / 180); const x = 148.5 - 18 * Math.cos(a), y = 37 - 18 * Math.sin(a); return <g key={i} transform={`translate(${r2(x)} ${r2(y)}) rotate(${r2((a * 180) / Math.PI + 270)}) scale(.7)`}><path d="M0 0C2.600-2.400 2.600-7 0-10-2.600-7-2.600-2.400 0 0Z" transform="rotate(28)" /><path d="M0 0C2.600-2.400 2.600-7 0-10-2.600-7-2.600-2.400 0 0Z" transform="rotate(-34) scale(.86)" /></g>; };
    return <><rect width="297" height="210" fill="#fffefb" /><path d="M0 0h297v210H0Z M9 9v192h279V9Z" fill="var(--a)" fillRule="evenodd" /><rect x="11.500" y="11.500" width="274" height="187" fill="none" stroke={`url(#${g})`} strokeWidth="1.500" /><path d="M9 60 60 9h10L9 70ZM288 60 237 9h-10l61 61ZM9 150l51 51h10L9 140ZM288 150l-51 51h-10l61-61Z" fill={`url(#${g})`} /><path d="M9 52V9h43ZM288 52V9h-43ZM9 158v43h43ZM288 158v43h-43Z" fill="var(--ad)" />
      <g fill={`url(#${g})`}>{Array.from({ length: 9 }, (_, i) => leaf(i))}<g transform="translate(297 0) scale(-1 1)">{Array.from({ length: 9 }, (_, i) => leaf(i))}</g></g></>; },
  junior: () => { const C = ["#f25f5c", "#ffb627", "#2fb57c", "#3d8bfd", "#a45ee5"]; const bits = [[22, 62], [35, 96], [20, 128], [34, 158], [275, 66], [262, 100], [277, 132], [263, 160], [52, 60], [246, 62]];
    return <><rect width="297" height="210" fill="#fffdf5" /><rect x="6" y="6" width="285" height="198" rx="9" fill="none" stroke="var(--a)" strokeWidth="2.600" /><rect x="10" y="10" width="277" height="190" rx="6.500" fill="none" stroke="#ffb627" strokeWidth="1" strokeDasharray="4 3" />
      <path d="M8 14Q148.500 50 289 14" fill="none" stroke="#5b6475" strokeWidth=".6" />{Array.from({ length: 19 }, (_, i) => { const u = (i + 0.7) / 19.4, x = 8 + 281 * u, y = 14 + 72 * u * (1 - u); return <path key={i} d={`M${r2(x - 5.4)} ${r2(y - 0.4)}h10.800l-5.400 11.500Z`} fill={C[i % 5]} />; })}
      {bits.map(([x, y], i) => i % 3 === 0 ? <polygon key={i} points={star(x, y, 5.5)} fill={C[i % 5]} /> : i % 3 === 1 ? <circle key={i} cx={x} cy={y} r="2.600" fill={C[(i + 1) % 5]} /> : <path key={i} d={`M${x - 5} ${y}q2.500-5 5 0t5 0`} fill="none" stroke={C[(i + 2) % 5]} strokeWidth="1.500" strokeLinecap="round" />)}
      <path d="M12 200c16-13 30-13 44 0ZM241 200c16-15 32-15 46 0Z" fill="#2fb57c" opacity=".28" /><path d="M36 200c14-10 30-10 44 0ZM218 200c12-9 26-9 38 0Z" fill="#3d8bfd" opacity=".2" /></>; },
};

/** Words across a design that hasn't been bought yet, so it can be tried but not used. */
function Sample({ text }: { text: string }) { const id = useId().replace(/\W/g, ""); return <svg className="sample" viewBox="0 0 297 210" preserveAspectRatio="none" aria-hidden><defs><pattern id={id} width="92" height="46" patternUnits="userSpaceOnUse" patternTransform="rotate(-27)"><text x="4" y="28" fontSize="15" fontWeight="800" letterSpacing="2" fontFamily="Figtree Variable, sans-serif" fill="#7a8496" fillOpacity=".34" stroke="#fff" strokeOpacity=".4" strokeWidth=".25">{text}</text></pattern></defs><rect width="297" height="210" fill={`url(#${id})`} /></svg>; }
const file = (id?: string) => (id ? `/files/${id}` : null);

const GALLERY_ART = { ...GALLERY_ONE, ...GALLERY_TWO };
export function Certificate({ template, color, school, heading, body, signs, vars, photo, w, options, sample, dateStamp }: CertProps) {
  const kind = certTemplate(template); const g = useId().replace(/\W/g, ""); const x = wording(body, vars); const who = signs.filter((v): v is string => !!v?.trim());
  if (kind === "letter") {
    const rows = [[w.student, vars.name], [w.number, vars.admission_no], [w.cls, vars.class], [w.born, vars.born], [w.joined, vars.joined], [w.session, vars.session]].filter((r) => r[1]);
    return <article className="sheet port" style={paperVars(color)}><div className="pg lx">
      <svg className="art" viewBox="0 0 210 297" aria-hidden><defs><Gold id={g} /></defs><rect width="210" height="297" fill="#fff" /><rect width="210" height="7" fill="var(--a)" /><rect y="7" width="210" height="1.300" fill={`url(#${g})`} /><rect y="289" width="210" height="8" fill="var(--a)" /><rect y="287.700" width="210" height="1.300" fill={`url(#${g})`} /><rect x="9" y="15" width="192" height="266" fill="none" stroke="var(--a)" strokeWidth=".3" /></svg>{options?.mark && <Watermark school={school} look={options.markLook} size={options.markSize} />}
      <header><Crest school={school} /><div><b className="sch">{school.name}</b>{school.motto && <i>{school.motto}</i>}<span>{school.line}</span></div></header>
      <h1>{heading}</h1><p className="meta">{w.date}: <b>{vars.date}</b></p><p className="whom">{w.whom}</p>
      <div className="txt pre">{x.name ? <>{x.before} <b>{x.name}</b>{/^[,.;:]/.test(body.slice(body.indexOf("{name}") + 6)) ? "" : " "}{x.whole.slice(x.whole.indexOf(x.name, x.before.length) + x.name.length).replace(/^ /, "")}</> : x.whole}</div>
      <div className="who"><dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>{photo && <img src={photo} alt="" />}</div>
      <footer>{(who.length ? who : [""]).slice(0, 2).map((v, i) => <div className="sg" key={i}>{v}</div>)}{!dateStamp && <div className="stamp">{w.stamp}</div>}</footer>{dateStamp}</div></article>;
  }
  const o: CertOptions = isPremium(kind) ? options ?? {} : markOnly(options ?? {}); const metal = METALS[o.metal ?? ""] ? o.metal! : GALLERY[kind]?.metal ?? "gold"; const mine = o.main ? ownColor(o.main) : null; const style = { ...paperVars(color), ...(mine && { "--a": mine.main, "--ad": mine.deep, "--at": mine.tint }), "--mt": METALS[metal].flat, ...(kind === "own" && { "--top": `${o.top ?? 18}em` }) } as CSSProperties;
  const long = x.name.length > 24 ? " long" : x.name.length > 17 ? " mid" : x.name.length > 13 ? " near" : ""; const wide = heading.length > 30 ? " wide" : heading.length > 22 ? " broad" : ""; const much = x.after.length > 330 ? " much" : x.after.length > 210 ? " some" : ""; const [one, two] = who; const ink = (id?: string) => id && <img className="ink" src={file(id)!} alt="" />;
  const bare = ["elegant", "junior", "modern", "champion", "rainbow", "own", "portrait"].includes(kind) || (!!GALLERY[kind] && !GALLERY[kind].seal); const seal = o.stamp ? <img className="stamped" src={file(o.stamp)!} alt="" /> : bare ? null : <Seal metal={metal} />;
  const dated = <div className="sg"><span className="val">{vars.date}</span>{w.date}</div>; const stamp = <div className="sg">{w.stamp}</div>;
  const foot = two ? <><div className="sg">{ink(o.sign1)}{one}</div><div className="mid">{seal}{!x.dated && <span className="when">{vars.date}</span>}</div><div className="sg">{ink(o.sign2)}{two}</div></> : <>{x.dated ? stamp : dated}<div className="mid">{seal}</div><div className="sg">{ink(o.sign1)}{one ?? ""}</div></>;
  const micro = `${school.name} · `.repeat(Math.ceil(230 / (school.name.length + 3))).toUpperCase(); const look = GALLERY[kind]; const drawing = GALLERY_ART[kind]?.(`url(#${g})`, g) ?? PREMIUM_ART[kind]?.(g, micro) ?? ART[kind]?.(g); const logo = o.logo === "none" ? null : <Crest school={school} className={`crest${o.logo ? ` ${o.logo}` : ""}`} />;
  const face = kind === "portrait" ? photo ? <img className="face" src={photo} alt="" /> : <span className="face"><Crest school={school} /></span> : null;
  const emblem = look?.emblem; const big = emblem && { "--ex": `${r2(emblem[0] / 2.97)}em`, "--ey": `${r2(emblem[1] / 2.97)}em`, "--d": `${r2((emblem[2] * 2) / 2.97)}em` } as CSSProperties;
  return <article className="sheet land" style={style}><div className={`pg cx cx-${kind}${look ? ` gx${look.side === "l" ? " ls" : ""}` : ""}${long}${wide}${much}${o.head ? ` hf-${o.head}` : ""}${o.name ? ` nf-${o.name}` : ""}${kind === "own" && o.light ? " light" : ""}`}>
    {kind === "own" ? (o.back ? <img className="art back" src={file(o.back)!} alt="" /> : <div className="art blank" />) : <svg className="art" viewBox="0 0 297 210" aria-hidden><defs><Gold id={g} metal={metal} /></defs>{drawing}</svg>}
    {o.mark && <Watermark school={school} look={o.markLook} size={o.markSize} />}
    {kind === "modern" || kind === "portrait" ? <aside>{face ?? <Crest school={school} />}<b className="sch">{school.name}</b>{school.motto && <i className="motto">{school.motto}</i>}{kind === "modern" && <Seal ribbon={false} />}</aside> : null}
    {big && <span className="emblem" style={big}><Crest school={school} /></span>}
    <div className="in">{look ? <div className="gh">{!emblem && logo}<div><p className="sch">{school.name}</p>{school.motto && <p className="motto">{school.motto}</p>}</div></div> : kind !== "modern" && kind !== "portrait" && kind !== "own" && <>{logo}<p className="sch">{school.name}</p>{school.motto && <p className="motto">{school.motto}</p>}</>}
      <h1>{heading}</h1>{x.before && <p className="lead">{x.before}</p>}{x.name && <p className="nm">{x.name}</p>}<p className="txt pre">{x.after}</p>{o.number && vars.serial && <p className="no">{w.serial} {vars.serial}</p>}<footer>{foot}</footer></div>{!o.stamp && dateStamp}</div>{sample && <Sample text={sample} />}</article>;
}
