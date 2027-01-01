import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { BedDouble, BookOpen, Boxes, Bus, CalendarCheck, ClipboardList, Globe, GraduationCap, HeartPulse, Laptop, Megaphone, MessageSquare, Banknote, Wallet } from "lucide-react";
import { getDb, s } from "@/db";
import { LangSelect } from "@/components/client";
import { LegalLinks } from "@/components/legal";
import { PlanCards } from "@/components/plans";
import { Cap } from "@/components/ui";
import { getLang, getPlatform } from "@/lib/core";
import { LANGS, translator } from "@/lib/i18n";
import { HOME, ZAMBIA, factsOf, pageFor, publicName, webAddress } from "@/lib/seo";
const MODS = [
  [GraduationCap, "Students and parents", "Admission, class promotion, ID cards, certificates and alumni, with a login for every family."], [CalendarCheck, "Attendance and timetable", "Take the register on a phone. Timetables warn you when a teacher or room is booked twice."],
  [ClipboardList, "Exams and report cards", "Teachers enter marks. Grades, averages, places and printable report cards are worked out for you."], [Wallet, "Fees and accounts", "Bill a whole class at once, print receipts, see who still owes, and follow income and expenses."],
  [Laptop, "Online learning", "Homework, study materials, live class links and online exams that mark themselves."], [Banknote, "Payroll and leave", "Monthly payslips, staff loans repaid from salary, and leave requests."],
  [BookOpen, "Library", "A book catalogue, lending and returns, with late books and fines."], [BedDouble, "Hostel", "Rooms, beds and who sleeps where."], [Bus, "Transport", "Routes, vehicles, drivers and a seat for each student."],
  [MessageSquare, "Front office", "Online applications, enquiries, visitors and complaints."], [HeartPulse, "Student welfare", "Behaviour and health records that parents can follow."], [Megaphone, "Communication", "Notices, messages, a calendar and a photo gallery."], [Globe, "School website", "Your own website with photos, news, programmes and online applications."], [Boxes, "Inventory", "What the school owns, where it is and what needs repair."],
] as const;
const ABOUT = "Students, attendance, exams and report cards, fees, payroll, library and school bus in one place. For schools in Zambia and all over the world.";
const ASKED = [
  ["What is a school management system?", "One place for the school's records and daily work: students, attendance, exams and report cards, fees, payroll, the library and the school bus. Staff, parents and students each see their own part."],
  ["Which countries can use it?", "Schools in any country. You choose your own currency and time zone, and the system speaks English, French and Swahili. For schools in Zambia, payslips also work out PAYE, NAPSA and NHIMA."],
  ["Do we have to install anything?", "No. It opens in the browser of a phone, a tablet or a computer with internet. On a phone you can also add it to the home screen, like an app."],
  ["Can parents and students use it?", "Yes. Each family gets its own login, and sees the marks, attendance, fees and news of its own children only."],
] as const;
export async function generateMetadata() {
  const [platform, lang] = [await getPlatform(), await getLang()]; const t = translator(lang);
  const x = pageFor(HOME[lang], { absolute: `${publicName(platform.name)}: ${t("online school management system")}` }, t(ABOUT), { url: "/dashboard.png", alt: t("The administrator's dashboard with student numbers, a calendar and charts") });
  return { ...x, alternates: { canonical: HOME[lang], languages: { ...HOME, "x-default": "/" } } };
}
export default async function Home() {
  const [platform, lang, db] = [await getPlatform(), await getLang(), await getDb()]; const t = translator(lang); const plans = await db.select().from(s.plans).where(eq(s.plans.active, true)).orderBy(asc(s.plans.sort)); const base = await webAddress(); const name = publicName(platform.name);
  const facts = { "@graph": [{ "@type": "Organization", "@id": `${base}/#us`, name, alternateName: platform.name, url: base, logo: `${base}/icon-512.png`, ...(platform.supportEmail && { email: platform.supportEmail }), ...(platform.supportPhone && { telephone: platform.supportPhone }) }, { "@type": "WebSite", name, alternateName: platform.name, url: base, inLanguage: Object.keys(LANGS), publisher: { "@id": `${base}/#us` } },
    { "@type": "SoftwareApplication", name, applicationCategory: "EducationalApplication", operatingSystem: "Web", url: base + HOME[lang].replace(/^\/$/, ""), description: t(ABOUT), image: `${base}/dashboard.png`, publisher: { "@id": `${base}/#us` }, ...(plans.length && { offers: plans.map((p) => ({ "@type": "Offer", name: p.name, price: p.monthlyPrice, priceCurrency: platform.currency })) }) }] };
  return <div className="pub"><script {...factsOf(facts)} /><header><div className="wrap"><Link href="/" className="logo"><Cap size={36} />{name}</Link><div><LangSelect key={lang} value={lang} options={LANGS} label={t("Language")} homes={HOME} /></div><a className="hide-s" href="#prices">{t("Prices")}</a><Link className="btn" href="/login">{t("Sign in")}</Link></div></header>
    <section className="hero"><div className="wrap"><div className="copy"><h1>{t("Run your whole school from one place")}</h1><p>{t("Students, attendance, exams, fees, staff, library and more. Rent it by the month, the term or the year.")}</p><div className="row"><Link className="btn primary big" href="/signup">{t("Start a free trial")}</Link><a className="btn big" href="#features">{t("See what's inside")}</a></div><p style={{ fontSize: "1rem" }}>{platform.trialDays} {t("days free with every feature. No payment needed to start.")}</p></div><img className="shot" src="/dashboard.png" width={1280} height={860} alt={t("The administrator's dashboard with student numbers, a calendar and charts")} /></div></section>
    <section className="band" id="features"><div className="wrap"><h2>{t("Everything a school needs")}</h2><p className="lead">{t("Administrators, teachers, accountants, librarians, students and parents each sign in to the parts they need.")}</p><ul className="mods">{MODS.map(([Icon, a, b]) => <li key={a}><Icon size={24} aria-hidden /><h3>{t(a)}</h3><p>{t(b)}</p></li>)}</ul></div></section>
    <section className="band tint" id="prices"><div className="wrap"><h2>{t("Prices")}</h2><p className="lead">{t("Try everything first. Choose a plan when the trial ends, and your records stay as you left them.")}</p><PlanCards plans={plans} currency={platform.currency} t={t} footer={() => <Link className="btn primary" href="/signup">{t("Start a free trial")}</Link>} /></div></section>
    <section className="band" id="questions"><div className="wrap"><h2>{t("Questions schools ask")}</h2><div className="asked">{ASKED.map(([q, a]) => <div key={q}><h3>{t(q)}</h3><p>{t(a)}</p></div>)}<div><h3>{t("What does it cost to start?")}</h3><p>{platform.trialDays} {t("days free with every feature. No payment needed to start.")}</p></div></div></div></section>
    <footer className="foot"><div className="wrap row between"><span>{name}</span><span>{[platform.supportEmail, platform.supportPhone].filter(Boolean).join(" · ")}</span><span className="row">{Object.entries(LANGS).filter(([k]) => k !== lang).map(([k, v]) => <a key={k} href={HOME[k as keyof typeof HOME]} hrefLang={k} lang={k}>{v}</a>)}<Link href={ZAMBIA} hrefLang="en">{t("Schools in Zambia")}</Link><LegalLinks /></span></div></footer></div>;
}
