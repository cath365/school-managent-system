import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { Banknote, Bus, ClipboardList, Globe, Laptop, MessageSquare, Users, Wallet } from "lucide-react";
import { getDb, s } from "@/db";
import { LegalLinks } from "@/components/legal";
import { PlanCards } from "@/components/plans";
import { Cap } from "@/components/ui";
import { getPlatform } from "@/lib/core";
import { fmtMoney, fmtNum } from "@/lib/format";
import { translator } from "@/lib/i18n";
import { ZAMBIA, factsOf, pageFor, publicName, webAddress } from "@/lib/seo";
/* For schools in Zambia, and for who searches "school management system Zambia". In English only, whatever language was chosen before: proxy.ts.
   It says only what the system does. Prices come from the plans. docs/search-engines.md */
export const dynamic = "force-dynamic";
const TITLE = "School management system in Zambia", SHOT = "The administrator's dashboard with student numbers, a calendar and charts";
const ABOUT = "Run your school in Zambia from one place: fees in kwacha, report cards, payslips with PAYE, NAPSA and NHIMA, texts to parents and the school bus.";
const PARTS = [
  [Wallet, "School fees in kwacha", "Bill a whole class at once. Record what was paid in cash, at the bank or by mobile money, print the receipt, and see who still owes."],
  [Banknote, "PAYE, NAPSA and NHIMA", "Payslips work them out for each worker. Every month you see what to send to ZRA, NAPSA and NHIMA, and by which day."],
  [ClipboardList, "Report cards every term", "Teachers enter the marks. Grades, averages and places are worked out, and the report cards are ready to print."],
  [MessageSquare, "Texts to parents", "An SMS reaches every parent's phone, even a simple one without internet: fees that are still owed, a child marked absent, news from the school. You buy texts as you need them."],
  [Bus, "The school bus on a map", "The driver follows the route by the names of places, such as Mtendere or Helen Kaunda. Parents see where the bus is and are told when it is near."],
  [Users, "A login for every family", "Parents see the marks, attendance and fees of their own children, on a phone."],
  [Laptop, "Learning at home", "Homework, study materials, links to live classes, and online exams that mark themselves."],
  [Globe, "A website for your school", "Your photos, news and programmes, with a form where parents apply for a place."],
] as const;
export async function generateMetadata() { return pageFor(ZAMBIA, TITLE, ABOUT, { url: "/dashboard.png", alt: SHOT }); }
export default async function Zambia() {
  const [platform, db, base] = [await getPlatform(), await getDb(), await webAddress()]; const t = translator("en"), name = publicName(platform.name); const plans = await db.select().from(s.plans).where(eq(s.plans.active, true)).orderBy(asc(s.plans.sort)); const low = [...plans].sort((a, b) => a.monthlyPrice - b.monthlyPrice)[0];
  const asked = [
    ...(low ? [["What does a school management system cost in Zambia?", `Ours starts at ${fmtMoney(low.monthlyPrice, platform.currency)} a month${low.studentLimit ? ` for up to ${fmtNum(low.studentLimit)} active students` : ""}. You can pay by the month, the term or the year.`]] : []),
    ["Can we try it before we pay?", `Yes. You get every feature free for ${platform.trialDays} days, and no payment is needed to start.`],
    ["Does our school have to be in Lusaka?", "No. It works online, so a school in any province can use it, anywhere with internet."],
    ["What do we need to use it?", "A phone, a tablet or a computer with internet. There is nothing to install."],
    ["Can we bring in the lists we already have?", "Yes. You can bring in your students, parents and staff from an Excel file."],
    ["Who can see our records?", "The people your school gives a login, and each one sees their own part: a parent sees only their own children. Our support staff can look only when your school asks for help, and every such visit is written down for the school to see."],
  ];
  const facts = { "@graph": [{ "@type": "Organization", "@id": `${base}/#us`, name, alternateName: platform.name, url: base, logo: `${base}/icon-512.png`, areaServed: { "@type": "Country", name: "Zambia" }, ...(platform.supportEmail && { email: platform.supportEmail }), ...(platform.supportPhone && { telephone: platform.supportPhone }) },
    { "@type": "SoftwareApplication", name, applicationCategory: "EducationalApplication", operatingSystem: "Web", url: base + ZAMBIA, description: ABOUT, image: `${base}/dashboard.png`, publisher: { "@id": `${base}/#us` }, ...(plans.length && { offers: plans.map((p) => ({ "@type": "Offer", name: p.name, price: p.monthlyPrice, priceCurrency: platform.currency })) }) }] };
  return <div className="pub"><script {...factsOf(facts)} /><header><div className="wrap"><Link href="/" className="logo"><Cap size={36} />{name}</Link><a className="hide-s" href="#prices">Prices</a><Link className="btn" href="/login">Sign in</Link></div></header>
    <section className="hero"><div className="wrap"><div className="copy"><h1>The school management system for schools in Zambia</h1><p>Fees in kwacha, report cards, payslips with PAYE, NAPSA and NHIMA, texts to parents, and the school bus on a map. All in one place.</p><div className="row"><Link className="btn primary big" href="/signup">Start a free trial</Link><a className="btn big" href="#prices">See the prices</a></div><p style={{ fontSize: "1rem" }}>{platform.trialDays} days free with every feature. No payment needed to start.</p></div><img className="shot" src="/dashboard.png" width={1280} height={860} alt={SHOT} /></div></section>
    <section className="band" id="features"><div className="wrap"><h2>Made for how schools work in Zambia</h2><p className="lead">For nursery, primary, secondary and boarding schools. Head teachers, teachers, accountants and parents each sign in to the parts they need.</p><ul className="mods">{PARTS.map(([Icon, a, b]) => <li key={a}><Icon size={24} aria-hidden /><h3>{a}</h3><p>{b}</p></li>)}</ul></div></section>
    <section className="band tint" id="prices"><div className="wrap"><h2>Prices</h2><p className="lead">Try everything first, then choose a plan. Each plan shows which parts are in it.</p><PlanCards plans={plans} currency={platform.currency} t={t} footer={() => <Link className="btn primary" href="/signup">Start a free trial</Link>} /></div></section>
    <section className="band" id="questions"><div className="wrap"><h2>Questions from schools in Zambia</h2><div className="asked">{asked.map(([q, a]) => <div key={q}><h3>{q}</h3><p>{a}</p></div>)}</div></div></section>
    <footer className="foot"><div className="wrap row between"><span>{name}</span><span>{[platform.supportEmail, platform.supportPhone].filter(Boolean).join(" · ")}</span><span className="row"><Link href="/">Home</Link><LegalLinks /></span></div></footer></div>;
}
