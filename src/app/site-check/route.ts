import { eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { ownHost } from "@/lib/domain";

/** Answers, on a school's own address, which school's website opens there. The owner's Check button asks this (lib/domain-check). */
export async function GET(req: Request) {
  const own = ownHost(req.headers.get("host"), process.env.APP_URL);
  const [x] = own ? await (await getDb()).select({ slug: s.schools.slug }).from(s.schools).where(eq(s.schools.domain, own)) : [];
  return Response.json({ school: x?.slug ?? null }, { headers: { "Cache-Control": "no-store" } });
}
