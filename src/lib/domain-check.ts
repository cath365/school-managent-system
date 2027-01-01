import "server-only";

// DOMAIN_TEST_URL is only for the automatic tests: the address that answers in place of the school's. It is ignored online.
const fake = () => (process.env.DATABASE_URL ? undefined : process.env.DOMAIN_TEST_URL);

/** Opens a school's own address the way a visitor would. Null when its website answers there, or what is wrong. */
export async function domainProblem(domain: string, slug: string): Promise<string | null> {
  let res: Response;
  try { res = await fetch(`${fake() ?? "https:/"}/${domain}/site-check`, { cache: "no-store", signal: AbortSignal.timeout(12_000) }); }
  catch (e) {
    const code = String((e as { cause?: { code?: unknown } })?.cause?.code ?? "");
    if (/ENOTFOUND|EAI_AGAIN|ENODATA/.test(code)) return "The address doesn't lead anywhere yet. Check the records at the company where it was bought, and try again in an hour.";
    if (/CERT|SSL|TLS|EPROTO/i.test(code)) return "The address leads somewhere, but its secure connection isn't ready. Vercel makes it by itself once the records are right. Try again in an hour.";
    return "The address didn't answer. Check that it is added in Vercel and that the records are right, then try again in an hour.";
  }
  const said = await res.json().catch(() => null) as { school?: unknown } | null;
  return said?.school === slug ? null : "The address opens another website. Check the records at the company where it was bought, and that the address is added in Vercel.";
}
