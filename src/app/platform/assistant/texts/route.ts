import { requireOwner } from "@/lib/core";
import { isUuid } from "@/lib/format";
import { approveText, cancelText } from "@/lib/reminders";

/* The owner approves or cancels a text to a school that their assistant prepared (lib/reminders.ts). */
export async function POST(req: Request) {
  const { db, user } = await requireOwner();
  const b = await req.json().catch(() => null) as { id?: unknown; do?: unknown } | null;
  const id = typeof b?.id === "string" && isUuid(b.id) ? b.id : null; if (!id || (b?.do !== "approve" && b?.do !== "cancel")) return Response.json({ error: "Not understood." }, { status: 400 });
  const who = { userId: user.id, schoolId: null, role: "owner" };
  return Response.json(b.do === "approve" ? await approveText(db, who, id) : await cancelText(db, who, id));
}
