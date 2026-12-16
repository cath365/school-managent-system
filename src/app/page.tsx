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
const MODS = [
  [GraduationCap, "Students and parents", "Admission, class promotion, ID cards, certificates and alumni, with a login for every family."], [CalendarCheck, "Attendance and timetable", "Take the register on a phone. Timetables warn you when a teacher or room is booked twice."],
  [ClipboardList, "Exams and report cards", "Teachers enter marks. Grades, averages, places and printable report cards are worked out for you."], [Wallet, "Fees and accounts", "Bill a whole class at once, print receipts, see who still owes, and follow income and expenses."],
  [Laptop, "Online learning", "Homework, study materials, live class links and online exams that mark themselves."], [Banknote, "Payroll and leave", "Monthly payslips, staff loans repaid from salary, and leave requests."],
  [BookOpen, "Library", "A book catalogue, lending and returns, with late books and fines."], [BedDouble, "Hostel", "Rooms, beds and who sleeps where."], [Bus, "Transport", "Routes, vehicles, drivers and a seat for each student."],
  [MessageSquare, "Front office", "Online applications, enquiries, visitors and complaints."], [HeartPulse, "Student welfare", "Behaviour and health records that parents can follow."], [Megaphone, "Communication", "Notices, messages, a calendar and a photo gallery."], [Globe, "School website", "Your own website with photos, news, programmes and online applications."], [Boxes, "Inventory", "What the school owns, where it is and what needs repair."],
] as const;
export default async function Home() {
  const [platform, lang, db] = [await getPlatform(), await getLang(), await getDb()]; const t = translator(lang); const plans = await db.select().from(s.plans).where(eq(s.plans.active, true)).orderBy(asc(s.plans.sort));
  return <div className="pub"><header><div className="wrap"><Link href="/" className="logo"><Cap size={36} />{platform.name}</Link><div><LangSelect value={lang} options={LANGS} label={t("Language")} /></div><a className="hide-s" href="#prices">{t("Prices")}</a><Link className="btn" href="/login">{t("Sign in")}</Link></div></header>
    <section className="hero"><div className="wrap"><div className="copy"><h1>{t("Run your whole school from one place")}</h1><p>{t("Students, attendance, exams, fees, staff, library and more. Rent it by the month, the term or the year.")}</p><div className="row"><Link className="btn primary big" href="/signup">{t("Start a free trial")}</Link><a className="btn big" href="#features">{t("See what's inside")}</a></div><p style={{ fontSize: "1rem" }}>{platform.trialDays} {t("days free with every feature. No payment needed to start.")}</p></div><img className="shot" src="/dashboard.png" width={1280} height={860} alt={t("The administrator's dashboard with student numbers, a calendar and charts")} /></div></section>
    <section className="band" id="features"><div className="wrap"><h2>{t("Everything a school needs")}</h2><p className="lead">{t("Administrators, teachers, accountants, librarians, students and parents each sign in to the parts they need.")}</p><ul className="mods">{MODS.map(([Icon, a, b]) => <li key={a}><Icon size={24} aria-hidden /><h3>{t(a)}</h3><p>{t(b)}</p></li>)}</ul></div></section>
    <section className="band tint" id="prices"><div className="wrap"><h2>{t("Prices")}</h2><p className="lead">{t("Try everything first. Choose a plan when the trial ends, and your records stay as you left them.")}</p><PlanCards plans={plans} currency={platform.currency} t={t} footer={() => <Link className="btn primary" href="/signup">{t("Start a free trial")}</Link>} /></div></section>
    <footer className="foot"><div className="wrap row between"><span>{platform.name}</span><span>{[platform.supportEmail, platform.supportPhone].filter(Boolean).join(" · ")}</span><LegalLinks /></div></footer></div>;
}
