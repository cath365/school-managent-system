/* A school's website on the school's own address, such as sunriseschool.com. The owner types the address on the school's page;
   src/proxy.ts shows that school's website to anyone who opens it. Signing in always happens on the platform's own address (APP_URL),
   and until APP_URL is set nothing here is used. Addresses are kept in small letters and without "www.". */

const NAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/;
const bare = (host: string) => host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "").replace(/^www\./, "");

/** The platform's own address, such as "schooldesk.com", or null when APP_URL isn't set. */
export function mainHost(appUrl: string | undefined) { try { return appUrl ? bare(new URL(appUrl).host) : null; } catch { return null; } }
const ours = (name: string, main: string) => name === main || /(^|\.)(vercel\.app|localhost)$/.test(name);

/** The school address a request came to, or null when it came to the platform itself. */
export function ownHost(host: string | null | undefined, appUrl: string | undefined) {
  const main = mainHost(appUrl); if (!host || !main) return null;
  const name = bare(host); return NAME.test(name) && !ours(name, main) ? name : null;
}

/** What the owner typed or pasted ("https://www.Sunrise.com/"), as the address to keep, or null when it can't be one. */
export function readDomain(typed: string, appUrl: string | undefined) {
  const x = typed.trim(); if (!x || /[\s@]/.test(x)) return null;
  let host: string; try { host = new URL(/^[a-z]+:\/\//i.test(x) ? x : `http://${x}`).hostname; } catch { return null; }
  const name = bare(host); return NAME.test(name) && !ours(name, mainHost(appUrl) ?? "") ? name : null;
}

/** Where a page asked for on a school's own address is found: a page of its website, a file that is the same everywhere, or the platform. */
export function ownRoute(path: string): "site" | "same" | "main" {
  if (/^\/(_next\/|files\/|visit$|site-check$|robots\.txt$|sitemap\.xml$)/.test(path)) return "same";
  return /^\/(app|platform|login|signup|zambia|privacy|terms|auth|email|momo|tracker|s)(\/|$)/.test(path) ? "main" : "site";
}
