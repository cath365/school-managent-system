import type { ReactNode } from "react";
import Link from "next/link";
import { count, eq } from "drizzle-orm";
import { s, type DB } from "@/db";
import { fmtMoney } from "@/lib/format";
import { isTestKey, ownerAccounts, ownerCardKey, rentAccounts } from "@/lib/momo";
import { cleanSetting, zamboxKeyShape, zamboxWallet } from "@/lib/sms";
import { SMS_PACKS, smsPrices } from "@/lib/sms-count";

const VERCEL_ENV = "https://vercel.com/cath365s-projects/school-managent-system/settings/environment-variables";
const ZAMBOX = "https://zambox.zambrite.com";
const SMS_COST = 0.25; // what Zambox charges for one SMS, for the first 1,000 each month, before tax
const LOW = 20; // below this many kwacha the wallet is shown as running low

type Step = { title: string; done: boolean; optional?: boolean; status: ReactNode; how: ReactNode };

/** The owner's checklist: what is set up, what isn't, and how to do each part. Checked afresh every time the dashboard opens. */
export async function OwnerGuide({ db, currency, prices }: { db: DB; currency: string; prices: Record<string, number> | undefined }) {
  const [wallet, accounts, [sent]] = await Promise.all([zamboxWallet(), ownerAccounts(db), db.select({ n: count() }).from(s.smsMessages).where(eq(s.smsMessages.status, "sent"))]);
  const key = zamboxKeyShape(); const connected = !!wallet && typeof wallet === "object"; const sender = cleanSetting(process.env.ZAMBOX_SENDER);
  const auto = rentAccounts(accounts, currency).filter((a) => a.provider !== "practice"); const numbers = accounts.filter((a) => a.numbers); const card = ownerCardKey();
  const money = (n: number) => fmtMoney(n, currency); const sms = smsPrices(prices, currency);
  const ext = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer">{text}</a>;

  const steps: Step[] = [
    { title: "Connect SMS to Zambox", done: connected && key.kind !== "test",
      status: connected ? (key.kind === "test" ? "Connected, but with a test key: no phone receives anything." : "Connected.") : wallet === null ? "Not set up yet." : `Zambox answered: ${wallet}`,
      how: <ol className="bullets">
        <li>On {ext(ZAMBOX, "zambox.zambrite.com")}, open <b>Developers → API Keys</b> and press <b>Create</b>.</li>
        <li>Name it "School website", choose the role <b>admin</b>, leave Expires empty, and make sure <b>Test key is NOT ticked</b>.</li>
        <li>Copy the whole key from the box that appears. It starts with <code>omk_</code>, not <code>omk_test_</code>, and is shown only once.</li>
        <li>In {ext(VERCEL_ENV, "Vercel → Environment Variables")}, put it in <code>ZAMBOX_API_KEY</code> (Production), save, and redeploy.</li>
      </ol> },
    { title: "Sender name", done: !!sender,
      status: sender ? <>Messages come from <b>{sender}</b>.</> : "Not set: messages come from Zambox's own name.",
      how: <p>Once Zambox approves your sender name (<b>Setup → Sender IDs</b>), put it in <code>ZAMBOX_SENDER</code> in {ext(VERCEL_ENV, "Vercel")} and redeploy. Ours is SCHOOLDESK.</p> },
    { title: "Keep your Zambox wallet topped up", done: connected && wallet.available >= LOW,
      status: connected ? <>Balance: <b>{wallet.currency} {wallet.available}</b>{wallet.available < LOW && ". Running low: top up before schools run out."}</> : "Connect Zambox first.",
      how: <><ol className="bullets">
        <li>On {ext(ZAMBOX, "zambox.zambrite.com")}, open <b>Billing → Prepaid Wallet</b>.</li>
        <li>Top up with <b>MTN Mobile Money</b> or <b>Airtel Money</b>, then approve the request on your phone with your PIN.</li>
        <li>The new balance shows here and under Settings → SMS service.</li>
      </ol><p className="small muted">Every SMS any school sends is paid from this wallet. If it runs empty, messages fail even though schools paid you. The first 10 SMS are free, and credit never expires.</p></> },
    { title: "Send a test SMS", done: sent.n > 0,
      status: sent.n > 0 ? `${sent.n} SMS delivered to Zambox so far.` : "No SMS has gone out yet.",
      how: <><ol className="bullets">
        <li>Under <Link href="/platform/schools">Schools</Link>, open your school and use <b>Give this design → 200 SMS</b> with amount <b>0</b>.</li>
        <li>Sign in as that school's administrator and add a parent called "Test" with <b>your own phone number</b>.</li>
        <li>On that parent's page, leave <b>Also send it by SMS</b> ticked and press <b>Create login</b>.</li>
        <li>An SMS from your sender name arrives within a minute. The school's SMS page shows it as <b>Sent</b>, with the password hidden. Then delete the Test parent.</li>
      </ol><p className="small muted">Send to one person while testing: a message to a group costs one SMS for each person.</p></> },
    { title: "Numbers schools pay you on by hand", done: numbers.length > 0,
      status: numbers.length ? `${numbers.length} number${numbers.length > 1 ? "s" : ""} shown to schools.` : "No number yet: schools only see your payment instructions.",
      how: <p>In <Link href="/platform/settings#mobile-money">Settings → Mobile money</Link>, add the number and the name on the account. A school sends the money and types in the transaction number, and you press <b>Confirm payment</b> under <Link href="/platform/payments">Payments</Link>.</p> },
    { title: "Automatic payments with Bila", done: auto.length > 0, optional: true,
      status: auto.length ? "On, through Bila." : "Off: you confirm every payment by hand.",
      how: <><ol className="bullets">
        <li>In your Bila dashboard, make a <b>secret API key</b> and copy your <b>wallet ID</b>.</li>
        <li>In <Link href="/platform/settings#mobile-money">Settings → Mobile money</Link>, open <b>Automatic payments</b>, paste them, tick <b>Real payments</b> and save.</li>
      </ol><p className="small muted">Then a request comes to the school's phone, and the subscription, SMS, designs and date stamp open by themselves as soon as it is paid. Bila's fee is added for the school, so you receive the whole amount.</p></> },
    { title: "School fees by phone with Bila Platforms", done: auto.some((a) => a.settings.platforms === "on"), optional: true,
      status: auto.some((a) => a.settings.platforms === "on") ? "Open: schools can set up their own balance at Bila." : "Off: parents pay the school by hand.",
      how: <><ol className="bullets">
        <li>Only a <b>registered business</b> can go live. In the Bila dashboard of your business account, open <b>Bila Platforms</b>, click <b>Start application</b> and wait for Bila's approval.</li>
        <li>Then edit your secret key and tick <b>Add merchants</b>, <b>View your merchants</b> and <b>Open money pages</b>. Older keys don't get these by themselves.</li>
        <li>In <Link href="/platform/settings#mobile-money">Settings → Mobile money</Link>, tick <b>Let schools take fees by phone</b> and save.</li>
        <li>Each school then opens <b>Online payments</b>, gives its details and finishes on Bila's page with the owner's ID and the school's papers.</li>
      </ol><p className="small muted">Parents' money goes straight to each school's own balance, and Bila pays the school. Your commission, at most 5%, comes to your wallet as the parent pays; anything more your agreement asks comes on the monthly statement.</p></> },
    { title: "Card payments with Stripe", done: !!card && !isTestKey(card), optional: true,
      status: !card ? "Off." : isTestKey(card) ? "A test key is saved, so cards stay off on the live site." : "On.",
      how: <p>Put your live Stripe secret key (<code>sk_live_…</code>) in <code>STRIPE_SECRET_KEY</code> in {ext(VERCEL_ENV, "Vercel")} and redeploy. Stripe takes its fee from what you receive.</p> },
  ];
  const needed = steps.filter((x) => !x.optional); const left = needed.filter((x) => !x.done).length;

  return <section className="card stack guide" id="guide">
    <details open={left > 0 || undefined}><summary><h2>Setup guide</h2><span className={`badge ${left ? "warn" : "good"}`}>{left ? `${needed.length - left} of ${needed.length} done` : "All set"}</span></summary>
      <div className="stack" style={{ marginTop: ".8rem" }}>
        {steps.map((x) => <details key={x.title} className="guide-step" open={(!x.done && !x.optional) || undefined}>
          <summary><span className={`badge ${x.done ? "good" : x.optional ? "" : "warn"}`}>{x.done ? "Done" : x.optional ? "Optional" : "To do"}</span> <b>{x.title}</b> <span className="muted small">{x.status}</span></summary>
          <div className="stack-s">{x.how}</div></details>)}
        <details className="guide-step"><summary><span className="badge">Info</span> <b>How you earn from SMS</b></summary><div className="stack-s">
          <p>Schools buy bundles from you. Zambox charges you about {money(SMS_COST)} for each SMS actually sent, so you keep the difference, and SMS a school never sends cost you nothing.</p>
          <div className="scroll"><table><thead><tr><th>Bundle</th><th className="num">School pays</th><th className="num">Zambox costs you</th><th className="num">You keep</th></tr></thead>
            <tbody>{SMS_PACKS.map((n) => <tr key={n}><td>{n} SMS</td><td className="num">{money(sms[n])}</td><td className="num">{money(n * SMS_COST)}</td><td className="num"><b>{money(sms[n] - n * SMS_COST)}</b></td></tr>)}</tbody></table></div>
          <p className="small muted">Zambox is cheaper as you send more each month (K0.22 after 1,000, K0.20 after 5,000) and its prices are before tax. Change your prices under <Link href="/platform/settings#designs">Settings → Prices of extras</Link>.</p>
        </div></details>
      </div></details></section>;
}
