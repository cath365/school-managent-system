import Link from "next/link";
import { LegalPage } from "@/components/legal";
import { getPlatform } from "@/lib/core";
import { pageFor } from "@/lib/seo";

export const generateMetadata = async () => pageFor("/terms", "Terms of service", `The terms under which schools rent and use ${(await getPlatform()).name}.`);
export default async function Terms() {
  const p = await getPlatform(); const n = p.name;
  return <LegalPage name={n} title="Terms of service" contact={p.supportEmail}>
    <p>These terms are the agreement between {n} and a school that uses it. By creating a school or using the system, the school accepts them. The person who signs up confirms that they may agree on the school's behalf.</p>

    <h2>The service</h2>
    <p>{n} is an online system for running a school: students, attendance, exams, fees, staff and the other parts described on our home page. Which parts a school can use depends on its plan.</p>

    <h2>Free trial</h2>
    <p>A new school can use every part free for {p.trialDays} days. No payment is needed to start. At the end of the trial, the school chooses a plan to keep using the system. Once a school pays, it gets the parts its plan includes, from the day it pays. If it later pays for another plan, the new plan starts at once and the paid time it still has is converted by price.</p>

    <h2>Plans and payment</h2>
    <ul>
      <li>Prices are shown on our home page and in the system. A school pays in advance, by the month, the term or the year.</li>
      <li>If a payment is late, the school can keep working for {p.graceDays} days. After that, the system closes for the school until it pays. Its records are kept and reappear as they were.</li>
      <li>We may change prices. We will write to schools at the email address they gave us at least 30 days before, and a change never affects a period that is already paid.</li>
      <li>Payments are not refunded for a period that has started, unless the law requires it or we agree otherwise.</li>
      <li>Some plans have a student limit. A school that needs more students moves to a larger plan.</li>
    </ul>

    <h2>The school's information</h2>
    <p>The information a school puts into {n} belongs to the school. We use it only to provide the system, as our <Link href="/privacy">privacy policy</Link> explains. The school's administrator can download a copy of its records at any time.</p>
    <p>The school is responsible for what it records: that it is accurate, and that the school has the right to collect it, including information about children and a parent's permission where the law asks for it.</p>

    <h2>Accounts and passwords</h2>
    <p>The school decides who gets a login and what they can see. Each person keeps their own password private. The school tells us straight away if it thinks someone else is using a login. The school is responsible for what is done with its logins.</p>

    <h2>Fair use</h2>
    <p>Nobody may use {n} to break the law, to harm or harass others, to try to reach another school's information, to upload harmful software, or to put an unreasonable load on the system. We may pause a school that does, and will tell the school why.</p>

    <h2>Availability and support</h2>
    <p>We work to keep the system running and its information safe, but we cannot promise it will never be interrupted. We may need short breaks for maintenance and will try to make them at quiet times. Schools can ask for help using the contact details below.</p>

    <h2>Ending the agreement</h2>
    <p>A school can stop at any time by not renewing its plan. It can ask us to delete its account and everything in it; this cannot be undone, so the school should download a copy first. We may end the service for a school that breaks these terms seriously or does not pay, after telling it.</p>

    <h2>Responsibility</h2>
    <p>As far as the law allows, we are not responsible for losses that come from using or not being able to use the system, beyond the amount the school paid us in the 12 months before the problem. Nothing in these terms takes away rights the school has under the law.</p>

    <h2>Changes to these terms</h2>
    <p>We may update these terms. We will write to schools before an important change takes effect. If a school keeps using {n} after that, the new terms apply.</p>
  </LegalPage>;
}
