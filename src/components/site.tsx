import Link from "next/link";
import { useId, type CSSProperties, type ReactNode } from "react";
import { ArrowRight, Clock, Mail, MapPin, Menu, Phone } from "lucide-react";
import { LangSelect } from "./client";
import { Social } from "./site-icons";
import { Cap } from "./ui";
import { LANGS, type T } from "@/lib/i18n";
import { paperColor } from "@/lib/papers";
import { whatsappLink, type Site } from "@/lib/site";
import type { SiteAt } from "@/lib/site-data";
import "./site.css";

export type SiteSchool = { name: string; slug: string; motto: string | null; logoId: string | null; address: string | null; city: string | null; country: string | null; phone: string | null; email: string; website: string | null };
export const photo = (id: string) => `/files/${id}`;
export const siteColors = (color: string) => { const c = paperColor(color); return { "--m": c.main, "--d": c.deep, "--tn": c.tint } as CSSProperties; };
export const Brand = ({ x }: { x: SiteSchool }) => <span className="w-brand">{x.logoId ? <img src={photo(x.logoId)} alt="" /> : <span className="w-cap"><Cap size={34} /></span>}<span><b>{x.name}</b>{x.motto && <small>{x.motto}</small>}</span></span>;
export const More = ({ href, children, className = "w-btn line" }: { href: string; children: ReactNode; className?: string }) => <Link className={className} href={href}>{children} <ArrowRight size={16} aria-hidden /></Link>;

/** A drawn school for places where no photo has been added yet, in the school's own colour. */
export function Campus({ className = "" }: { className?: string }) {
  const g = useId().replace(/\W/g, ""); const tree = (x: number, y: number, r: number) => <g key={x}><rect x={x - 3} y={y} width="6" height={r * 0.9} fill="#7a5a3c" /><circle cx={x} cy={y - r * 0.35} r={r} fill="#4f9b62" /><circle cx={x - r * 0.55} cy={y} r={r * 0.68} fill="#3f8753" /><circle cx={x + r * 0.5} cy={y - r * 0.05} r={r * 0.62} fill="#63ae74" /></g>;
  const windows = (x0: number, n: number, y0: number, rows: number) => Array.from({ length: n * rows }, (_, i) => <rect key={i} x={x0 + (i % n) * 46} y={y0 + Math.floor(i / n) * 44} width="32" height="25" rx="2" fill={`url(#${g}w)`} />);
  return <svg className={className} viewBox="0 0 1200 420" preserveAspectRatio="xMidYMax slice" aria-hidden><defs><linearGradient id={`${g}s`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#dcecfb" /><stop offset="1" stopColor="#f7fbff" /></linearGradient><linearGradient id={`${g}w`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#a9cdea" /><stop offset="1" stopColor="#7fb0d8" /></linearGradient></defs>
    <rect width="1200" height="420" fill={`url(#${g}s)`} /><g fill="#fff"><ellipse cx="240" cy="90" rx="90" ry="22" /><ellipse cx="300" cy="76" rx="60" ry="24" /><ellipse cx="930" cy="70" rx="100" ry="22" /><ellipse cx="880" cy="58" rx="56" ry="22" /></g><path d="M0 300c160-60 300-50 460-20s330-60 740 0v140H0Z" fill="#cfe5d3" />
    <g><rect x="150" y="205" width="360" height="150" fill="#f4f6fa" /><rect x="140" y="192" width="380" height="16" fill="var(--m)" />{windows(172, 7, 222, 3)}<rect x="690" y="205" width="360" height="150" fill="#f4f6fa" /><rect x="680" y="192" width="380" height="16" fill="var(--m)" />{windows(712, 7, 222, 3)}
      <rect x="500" y="150" width="200" height="205" fill="#fff" /><path d="M486 152 600 92l114 60Z" fill="var(--m)" /><circle cx="600" cy="130" r="13" fill="#f7b52c" /><rect x="486" y="150" width="228" height="10" fill="var(--d)" />{[522, 584, 646].map((x) => <rect key={x} x={x} y="178" width="32" height="46" rx="16" fill={`url(#${g}w)`} />)}<path d="M562 355v-62a38 38 0 0 1 76 0v62Z" fill="var(--d)" /><path d="M600 355v-100" stroke="#fff" strokeWidth="2" opacity=".5" /><rect x="544" y="352" width="112" height="8" fill="#d5dbe4" /></g>
    <path d="M0 358h1200v62H0Z" fill="#86c191" /><path d="M540 420 576 358h48l36 62Z" fill="#e9e3d6" /><path d="M1112 358V150" stroke="#9aa5b5" strokeWidth="5" /><path d="M1115 152c24-10 42 10 66 0v42c-24 10-42-10-66 0Z" fill="#f7b52c" />{[[70, 330, 46], [128, 342, 30], [548, 346, 0], [1090, 345, 34], [1030, 352, 24]].filter((t) => t[2]).map(([x, y, r]) => tree(x, y, r))}</svg>;
}

type Nav = { href: string; label: string }[];
export function SiteFrame({ x, at, site, lang, t, nav, apply, programmes, children, by }: { x: SiteSchool; at: SiteAt; site: Site; lang: string; t: T; nav: Nav; apply: string | null; programmes: string[]; children: ReactNode; by: string }) {
  const { home } = at; const wa = site.whatsapp && whatsappLink(site.whatsapp, x.country); const social = (["facebook", "instagram", "youtube", "tiktok"] as const).filter((k) => site[k]); const place = [x.address, x.city, x.country].filter(Boolean).join(", ");
  const links = nav.map((n) => <a key={n.href} href={n.href}>{n.label}</a>); const enter = apply ? <a className="w-btn" href={apply}>{t("Apply now")}</a> : <a className="w-btn" href={`${home}#contact`}>{t("Contact us")}</a>;
  return <div className="w" style={siteColors(site.color)} id="top">
    <header className="w-top"><div className="w-in"><Link href={home} className="w-home"><Brand x={x} /></Link><nav aria-label={t("Menu")} className="w-nav">{links}</nav>{enter}<details className="w-menu"><summary aria-label={t("Menu")}><Menu size={24} /></summary><div>{links}<a href="/login">{t("Sign in")}</a></div></details></div></header>
    <main>{children}</main>
    <footer className="w-foot"><div className="w-in w-foot-in"><div><Brand x={x} />{site.intro && <p>{site.intro}</p>}{(social.length > 0 || wa) && <p className="w-social">{social.map((k) => <a key={k} href={site[k]} target="_blank" rel="noreferrer" aria-label={{ facebook: "Facebook", instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok" }[k]}><Social kind={k} /></a>)}{wa && <a href={wa} target="_blank" rel="noreferrer" aria-label="WhatsApp"><Social kind="whatsapp" /></a>}</p>}</div>
      <div><h3>{t("Pages")}</h3>{links}<a href="/login">{t("Sign in")}</a></div>{programmes.length > 0 && <div><h3>{t("Programmes")}</h3>{programmes.slice(0, 6).map((p) => <a key={p} href={`${home}#programmes`}>{p}</a>)}</div>}
      <div className="w-reach"><h3>{t("Contact us")}</h3>{place && <p><MapPin size={17} aria-hidden /> <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${x.name}, ${place}`)}`} target="_blank" rel="noreferrer">{place}</a></p>}{x.phone && <p><Phone size={17} aria-hidden /> <a href={`tel:${x.phone.replace(/\s/g, "")}`}>{x.phone}</a></p>}<p><Mail size={17} aria-hidden /> <a href={`mailto:${x.email}`}>{x.email}</a></p>{site.hours && <p><Clock size={17} aria-hidden /> {site.hours}</p>}{x.website && /^https?:\/\//.test(x.website) && <p><a href={x.website} rel="noreferrer">{x.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a></p>}</div></div>
      <div className="w-end"><div className="w-in"><span>© {new Date().getFullYear()} {x.name}</span><span className="w-lang"><LangSelect value={lang} options={LANGS} label={t("Language")} /><a href={at.main}>{t("Website by")} {by}</a></span></div></div></footer>
    {wa && <a className="w-wa" href={wa} target="_blank" rel="noreferrer" aria-label={t("Chat on WhatsApp")}><Social kind="whatsapp" /></a>}
  </div>;
}
