import Link from "next/link";
import { count, eq } from "drizzle-orm";
import { Activity, Building2, ChartColumn, Eye, Landmark, LayoutDashboard, LifeBuoy, LogOut, Megaphone, MessageSquareText, Percent, Receipt, ScanSearch, ScrollText, Settings, Tags } from "lucide-react";
import { s } from "@/db";
import { logout } from "@/app/actions/auth";
import { NavLink, SideFrame } from "@/components/client";
import { Alerts } from "@/components/alerts";
import { unseen } from "@/lib/alerts";
import { Cap } from "@/components/ui";
import { requireOwner } from "@/lib/core";
export const metadata = { title: "Platform" };
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const { db, user, platform } = await requireOwner(); const [[p], [k], [d], [q], [sp], bell] = await Promise.all([db.select({ n: count() }).from(s.rentPayments).where(eq(s.rentPayments.status, "pending")), db.select({ n: count() }).from(s.tickets).where(eq(s.tickets.status, "open")), db.select({ n: count() }).from(s.designPurchases).where(eq(s.designPurchases.status, "pending")), db.select({ n: count() }).from(s.paymentIssues).where(eq(s.paymentIssues.status, "open")), db.select({ n: count() }).from(s.statementPayments).where(eq(s.statementPayments.status, "pending")), unseen(db, user.id, "en")]);
  const items = [["", "Dashboard", LayoutDashboard, 0], ["/schools", "Schools", Building2, 0], ["/payments", "Payments", Receipt, p.n + d.n], ["/revenue", "Revenue", ChartColumn, 0], ["/commission", "Commission", Percent, 0], ["/statements", "Statements", ScrollText, sp.n], ["/reconciliation", "Payment checks", ScanSearch, q.n], ["/visitors", "Visitors", Eye, 0], ["/plans", "Plans and prices", Tags, 0], ["/payroll-tax", "Payroll tax rates", Landmark, 0], ["/support", "Support", LifeBuoy, k.n], ["/notices", "Notices to schools", Megaphone, 0], ["/sms", "Text schools", MessageSquareText, 0], ["/activity", "Activity log", Activity, 0], ["/settings", "Settings", Settings, 0]] as const;
  return <div className="shell"><SideFrame label="Menu"><Link href="/platform" className="who"><Cap size={56} />{platform.name}</Link><nav aria-label="Menu">{items.map(([h, l, Icon, n]) => <NavLink key={h} href={`/platform${h}`} exact={!h}><Icon size={19} /> {l}{n > 0 && <span className="dot" style={{ position: "static", marginLeft: "auto" }}>{n}</span>}</NavLink>)}</nav></SideFrame>
    <div><div className="top"><span className="burger" style={{ width: 40 }} /><p className="session muted">Owner control panel</p><Alerts start={bell.n} list="/platform/alerts" words={{ notifications: "Notifications", open: "Open", later: "Later", more: "more", also: "Also ring when this site is closed", setup: "Setting up this device. The first time can take a minute…", blocked: "Notifications are blocked for this site. Allow them in your browser's settings, then try again.", failed: "This device could not be set up. Check the internet connection and try again." }} /><Link href="/platform/settings" className="row" style={{ textDecoration: "none", color: "inherit" }}><span className="avatar">{user.name.slice(0, 1)}</span><span className="uname small"><b>{user.name}</b></span></Link><form action={logout}><button className="icon-btn" aria-label="Sign out" title="Sign out"><LogOut size={20} /></button></form></div><main className="main">{children}</main></div></div>;
}
