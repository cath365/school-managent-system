import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/core";
import { isSocial, siteUrl, socialOn, startSocial } from "@/lib/social";

/** The "Continue with…" buttons lead here. With ?connect=1 the account is added to the person who is signed in. */
export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params; if (!isSocial(provider) || !socialOn().includes(provider)) notFound();
  const here = new URL(req.url); const site = await siteUrl(); const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (host && new URL(site).host !== host) redirect(`${site}/auth/${provider}${here.search}`); // the same site under another address: cookies wouldn't follow
  const session = await getSession(); const connecting = here.searchParams.get("connect") === "1";
  if (connecting && (!session || session.supportBy)) redirect("/login");
  redirect(await startSocial(provider, connecting ? session!.user.id : null));
}
