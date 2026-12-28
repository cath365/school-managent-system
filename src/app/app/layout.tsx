import Link from "next/link";
import { and, count, desc, eq, gte, isNull, or } from "drizzle-orm";
import { BarChart3, Bell, BedDouble, BookOpen, Boxes, Bus, CalendarCheck, ChevronRight, ClipboardList, Contact, Globe, GraduationCap, HeartPulse, Laptop, LayoutDashboard, Lock, LogOut, Mail, Megaphone, School, Settings, Users, Wallet, Banknote, Landmark, Sparkles } from "lucide-react";
import { s } from "@/db";
import { logout } from "@/app/actions/auth";
import { endSupport } from "@/app/actions/platform";
import { Alerts } from "@/components/alerts";
import { LangSelect, NavGroup, NavLink, SideFrame } from "@/components/client";
import { Cap, Letterhead } from "@/components/ui";
import { paperColor } from "@/lib/papers";
import { requireSchool } from "@/lib/core";
import { ROLE_LABEL } from "@/lib/access";
import { LANGS } from "@/lib/i18n";
import { fmtMoment } from "@/lib/format";
import { navFor } from "@/lib/nav";

const ICON: Record<string, typeof Users> = { students: GraduationCap, parents: Users, staff: Contact, classes: School, attendance: CalendarCheck, learning: Laptop, exams: ClipboardList, finance: Wallet, hr: Banknote, library: BookOpen, hostel: BedDouble, transport: Bus, inventory: Boxes, frontoffice: Bell, welfare: HeartPulse, communication: Megaphone, website: Globe, reports: BarChart3, settings: Settings, oversight: Landmark, ai: Sparkles };

export async function generateMetadata() {
  const ctx = await requireSchool({ evenIfClosed: true });
  return { title: { default: ctx.school.name, template: `%s | ${ctx.school.name}` } };
}
export default async function SchoolLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireSchool({ evenIfClosed: true });
  const { db, sid, t, rent, school } = ctx; const admin = ctx.role === "admin";
  const [[term], [{ n: unread }], [notice], [{ n: waiting }]] = await Promise.all([
    db.select({ term: s.terms.name, year: s.years.name }).from(s.terms).innerJoin(s.years, eq(s.years.id, s.terms.yearId)).where(and(eq(s.terms.schoolId, sid), eq(s.terms.isCurrent, true))).limit(1),
    db.select({ n: count() }).from(s.messages).where(and(eq(s.messages.schoolId, sid), eq(s.messages.recipientId, ctx.user.id), isNull(s.messages.readAt))),
    admin ? db.select().from(s.platformNotices).where(or(isNull(s.platformNotices.activeUntil), gte(s.platformNotices.activeUntil, ctx.today))).orderBy(desc(s.platformNotices.createdAt)).limit(1) : Promise.resolve([]),
    db.select({ n: count() }).from(s.alerts).where(and(eq(s.alerts.userId, ctx.user.id), isNull(s.alerts.seenAt))),
  ]);
  const groups = rent.open ? navFor(ctx, admin) : [];
  const days = (n: number) => `${n} ${t(n === 1 ? "day" : "days")}`;
  return <div className="shell">
    <SideFrame label={t("Menu")}>
      <Link href="/app" className="who">{school.logoId ? <img src={`/files/${school.logoId}`} alt="" /> : <Cap size={56} />}{school.name}</Link>
      <nav aria-label={t("Menu")}>
        <NavLink href="/app" exact><LayoutDashboard size={19} /> {t("Dashboard")}</NavLink>
        {groups.map((g) => { const Icon = ICON[g.icon]; const lock = <Lock size={14} className="lock" role="img" aria-label={t("Not in your plan")} />;
          if (g.items.every((i) => i.locked)) return <NavLink key={g.label} href={g.items[0].href}><Icon size={19} /> {t(g.label)} {lock}</NavLink>;
          return g.items.length === 1 ? <NavLink key={g.label} href={g.items[0].href}><Icon size={19} /> {t(g.items[0].label)}</NavLink>
            : <NavGroup key={g.label} hrefs={g.items.filter((i) => !i.locked).map((i) => i.href)} summary={<><Icon size={19} /> {t(g.label)} <ChevronRight size={16} className="chev" /></>}>{g.items.map((i) => <NavLink key={i.label} href={i.href} exact={i.href === "/app/invoices" || i.href === "/app/assistant"}>{t(i.label)} {i.locked && lock}</NavLink>)}</NavGroup>; })}
      </nav>
    </SideFrame>
    <div>
      {ctx.supportBy && <div className="strip support no-print"><span>You are signed in to {school.name} as platform support.</span><form action={endSupport}><button className="btn slim">Leave this school</button></form></div>}
      {admin && rent.state === "trial" && !rent.paid && <div className="strip info">{t("Free trial")}: {days(rent.daysLeft)} {t("left, with every feature open.")} <Link href="/app/subscription">{t("Choose a plan")}</Link></div>}
      {admin && rent.state === "active" && rent.daysLeft <= 7 && <div className="strip">{t("Your subscription ends in")} {days(rent.daysLeft)}. <Link href="/app/subscription">{t("Renew now")}</Link></div>}
      {admin && rent.state === "grace" && <div className="strip">{t("Your subscription ended on")} {fmtMoment(rent.end, ctx.tz, ctx.lang, false)}. {t("Renew now to keep the school open.")} <Link href="/app/subscription">{t("Renew now")}</Link></div>}
      {notice && <div className="strip info"><b>{notice.title}:</b> {notice.body}</div>}
      <div className="top">
        <span className="burger" style={{ width: 40 }} />
        <p className="session">{term ? <><span className="muted">{t("Current session")}:</span> <b>{term.year}, {term.term}</b></> : admin && <Link href="/app/terms">{t("Set the current term")}</Link>}</p>
        <LangSelect value={ctx.lang} options={LANGS} label={t("Language")} />
        {rent.open && <Link className="icon-btn" href="/app/messages" aria-label={`${t("Messages")} (${unread})`}><Mail size={20} />{unread > 0 && <span className="dot">{unread}</span>}</Link>}
        {rent.open && !ctx.supportBy && <Alerts start={waiting} words={{ notifications: t("Notifications"), open: t("Open"), later: t("Later"), more: t("more"), also: t("Also ring when this site is closed"), setup: t("Setting up this device. The first time can take a minute…"), blocked: t("Notifications are blocked for this site. Allow them in your browser's settings, then try again."), failed: t("This device could not be set up. Check the internet connection and try again.") }} />}
        <Link href="/app/account" className="row" style={{ textDecoration: "none", color: "inherit", flexWrap: "nowrap" }}><span className="avatar">{ctx.user.name.slice(0, 1).toUpperCase()}</span><span className="uname small"><b>{ctx.user.name}</b><br /><span className="muted">{t(ROLE_LABEL[ctx.role])}</span></span></Link>
        <form action={logout}><button className="icon-btn" aria-label={t("Sign out")} title={t("Sign out")}><LogOut size={20} /></button></form>
      </div>
      <main className="main"><div className="print-head" style={{ borderColor: paperColor(school.reportStyle.color).main }}><Letterhead school={school} /></div>{children}</main>
    </div>
  </div>;
}
