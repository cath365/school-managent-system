import Link from "next/link";
import { LegalPage } from "@/components/legal";
import { getPlatform } from "@/lib/core";
import { pageFor } from "@/lib/seo";

export const generateMetadata = async () => pageFor("/privacy", "Privacy policy", `What personal information ${(await getPlatform()).name} holds for schools, why, where it is kept and who can see it.`);
export default async function Privacy() {
  const p = await getPlatform(); const n = p.name;
  return <LegalPage name={n} title="Privacy policy" contact={p.supportEmail} updated="31 December 2026">
    <p>{n} is a school management system that schools rent. This page explains what personal information it holds, why, where it is kept and who can see it. We wrote it for school leaders, staff, parents and students.</p>

    <h2>Who is responsible</h2>
    <p>Each school decides what it records about its students, parents and staff, and is responsible for that information. We keep it and process it for the school, only to run the system. For the people who sign a school up and pay for it, we are responsible for their account and payment details.</p>
    <p>If you are a parent, student or member of staff, your school is the first place to ask about your information. You can also write to us.</p>

    <h2>What is kept</h2>
    <ul>
      <li><b>School details:</b> name, contact details, logo and settings.</li>
      <li><b>Students and parents:</b> names, class, admission details, contact details, attendance, marks and report cards, fees and payments, and anything else the school chooses to record, such as photos, behaviour and health notes, library, hostel and transport records.</li>
      <li><b>Staff:</b> names, contact details, role, attendance, leave, payslips and loans.</li>
      <li><b>Files</b> that people upload, such as logos, photos, homework and receipts.</li>
      <li><b>Sign-in and activity:</b> each person's login, a protected copy of their password (never the password itself), when they signed in, and a log of important changes made in the school, such as who changed a mark or recorded a payment.</li>
      <li><b>Payments to us:</b> the plan chosen, amounts, dates and payment references. Card and mobile money details are handled by the payment provider, not stored by us.</li>
    </ul>

    <h2>Why it is used</h2>
    <p>Only to provide the system to the school: to show each person the parts they need, work out marks and fees, print reports and receipts, take payments, keep the system safe and help when the school asks for support. We do not sell personal information, show advertising, or use it to build profiles of people.</p>

    <h2>Children</h2>
    <p>Most students are children. Their information is entered by their school, which must have the right to collect it, including a parent's permission where the law asks for it. Students see only their own records; parents see only their own children's.</p>

    <h2>Who can see it</h2>
    <ul>
      <li>People at the school, each only as far as their role allows. For example, a teacher sees their own classes and a parent sees their own children.</li>
      <li>Schools never see each other's information.</li>
      <li>Our support staff, only when the school asks for help. A support visit lasts at most two hours, shows a banner on screen and is written in the school's activity log.</li>
      <li>The companies that run the system for us: Supabase (database and file storage, kept in Ireland, in the European Union) and Vercel (the servers that run the website). When someone pays online, the payment provider they choose, such as a mobile money service or a card payment company.</li>
      <li>If the school uses the AI assistant and the AI tools for teachers: the company whose AI writes the answer, which is Anthropic, OpenAI or Groq, reached directly or through Vercel. It receives what the person typed and the school records needed for the answer. These can include names of students, parents and staff, classes, attendance, marks and fees. The system leaves out phone numbers, medical notes and what each person is paid, unless someone typed them into a question or a message. The AI shows a person only what they may already see in the system.</li>
      <li>If the school sends text messages: Zambox, which delivers them. It receives the phone number and the message.</li>
      <li>If the school uses the bus map: the services that draw the map, work out the road and look up places, such as Mapbox, Esri, OpenFreeMap, OpenStreetMap and Photon. They receive places, such as where the bus and the pick-up points are or the name of a place someone looks for, but not the names of people.</li>
      <li>News about a child is emailed to the parent or guardian on the child's record, through an email service such as Gmail or Resend. Every email has a link to stop them. We keep a list of sent emails for 90 days. Health details are never put in an email.</li>
      <li>If you turn on notifications for a phone or computer, they are delivered by the maker of your browser, such as Google, Apple or Mozilla. They are encrypted, so those companies can't read them. Signing out stops them.</li>
      <li>Authorities, only when the law requires it.</li>
    </ul>

    <h2 id="google-facebook">Signing in with Google or Facebook</h2>
    <p>This is optional. If you choose it, Google or Facebook tells us your name, your email address and the number they know you by. We use these only to create your login and sign you in. We never see your Google or Facebook password, and we never post anything or read your contacts.</p>
    <p>To remove it, open <b>My account</b> and choose <b>Disconnect</b>. To have your login and the details that came with it deleted, ask your school or write to us.</p>

    <h2>How it is protected</h2>
    <p>Information travels over encrypted connections. Passwords are stored in a form that cannot be turned back into the password. Uploaded files are private: each time a file is opened, the system checks that the person may see it. The database opens only with its own password, which only we hold. It is used by the system itself and by the program that makes our backup copies. Those copies are kept on our own computer, apart from the companies above.</p>

    <h2>How long it is kept</h2>
    <p>A school's information is kept while the school uses {n}. If the trial or subscription ends, the records are kept so the school can return to them. When a school asks us to delete its account, we delete everything that belongs to it, including uploaded files. Copies may remain in backups for a short time before they are overwritten.</p>
    <p>A school's administrator can download a copy of the school's records at any time from the system.</p>

    <h2>Your rights</h2>
    <p>You can ask to see the information held about you, to have it corrected, or to have it deleted where it is no longer needed. Ask your school, or write to us and we will work with your school to answer. You can also complain to the data protection authority in your country, such as Zambia's Data Protection Commissioner.</p>

    <h2>Cookies</h2>
    <p>The system uses two small cookies: one that keeps you signed in, and one that remembers the language you chose. There are no advertising or tracking cookies.</p>

    <h2>Changes</h2>
    <p>If we change this policy in a way that matters, we will write to schools before the change takes effect. See also our <Link href="/terms">terms of service</Link>.</p>
  </LegalPage>;
}
