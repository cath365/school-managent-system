import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { isUuid } from "@/lib/format";
import { translateMessage } from "@/lib/i18n";
import { approveText, cancelText } from "@/lib/reminders";

/* Approve or cancel a text the assistant prepared (lib/reminders.ts). Only the person who set it approves it; a support visit can't. */
export async function POST(req: Request) {
  const ctx = await requireSchool(guard("assistant"));
  const b = await req.json().catch(() => null) as { id?: unknown; do?: unknown } | null;
  const id = typeof b?.id === "string" && isUuid(b.id) ? b.id : null; if (!id || (b?.do !== "approve" && b?.do !== "cancel")) return Response.json({ error: "Not understood." }, { status: 400 });
  if (ctx.supportBy) return Response.json({ error: translateMessage(ctx.lang, "A support visit can't approve or cancel texts.") }, { status: 403 });
  const who = { userId: ctx.user.id, schoolId: ctx.sid, role: ctx.role };
  const r: { status?: string; error?: string } = b.do === "approve" ? await approveText(ctx.db, who, id) : await cancelText(ctx.db, who, id);
  return Response.json(r.error ? { ...r, error: translateMessage(ctx.lang, r.error) } : r);
}
