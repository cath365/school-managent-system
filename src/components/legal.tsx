import Link from "next/link";
import type { ReactNode } from "react";
import { Cap } from "@/components/ui";
import { publicName } from "@/lib/seo";

/* The shared frame of the terms and privacy pages. Their wording is in English only: a legal text
   should be translated by a person, not word by word. */
export const UPDATED = "13 December 2026";
export function LegalPage({ name, title, contact, updated = UPDATED, children }: { name: string; title: string; contact: string | null; updated?: string; children: ReactNode }) {
  return <div className="pub"><header><div className="wrap"><Link href="/" className="logo"><Cap size={36} />{publicName(name)}</Link><Link className="btn" href="/login">Sign in</Link></div></header>
    <main className="band"><article className="wrap legal"><h1>{title}</h1><p className="muted">Last updated {updated}</p>{children}
      <h2>Contact</h2><p>{contact ? <>Write to <a href={`mailto:${contact}`}>{contact}</a> with any question about this page.</> : "Use the contact details on our home page with any question about this page."}</p></article></main>
    <LegalFooter name={name} /></div>;
}
export const LegalLinks = () => <span className="row"><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link></span>;
export const LegalFooter = ({ name }: { name: string }) => <footer className="foot"><div className="wrap row between"><span>{publicName(name)}</span><LegalLinks /></div></footer>;
