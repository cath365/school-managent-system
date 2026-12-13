import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { s, type DB } from "@/db";

/**
 * Uploaded files live in Supabase Storage when SUPABASE_URL and SUPABASE_SECRET_KEY are set,
 * in a private bucket that only this server can read. Without them (on your own computer) the
 * bytes stay in the database, as before. A file row with empty data and a size above zero is
 * one whose bytes are in storage, at "<school id or platform>/<file id>".
 */
const BUCKET = () => process.env.FILES_BUCKET || "school-files";
const config = () => {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, ""); const key = process.env.SUPABASE_SECRET_KEY;
  return url && key && !/PASTE/.test(key) ? { url, key } : null;
};
export const storageOn = () => config() !== null;
export const storagePath = (schoolId: string | null, fileId: string) => `${schoolId ?? "platform"}/${fileId}`;
export const inStorage = (f: { size: number; data: Uint8Array | null }) => f.size > 0 && (!f.data || f.data.length === 0);

async function call(path: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  const c = config(); if (!c) throw new Error("File storage is not set up.");
  return fetch(`${c.url}/storage/v1${path}`, { ...init, headers: { apikey: c.key, Authorization: `Bearer ${c.key}`, ...init.headers } });
}
const storageError = async (r: Response, what: string) => new Error(`${what} failed (${r.status}): ${(await r.text()).slice(0, 200)}`);

let bucketReady: Promise<void> | null = null;
/** Creates the private bucket the first time it is needed. */
function ensureBucket() {
  bucketReady ??= (async () => {
    const r = await call("/bucket", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: BUCKET(), name: BUCKET(), public: false }) });
    if (!r.ok && !/already exists|Duplicate/i.test(await r.clone().text())) throw await storageError(r, "Creating the file bucket");
  })().catch((e) => { bucketReady = null; throw e; });
  return bucketReady;
}

export async function putObject(path: string, bytes: Uint8Array, mime: string, replace = false) {
  await ensureBucket();
  const r = await call(`/object/${BUCKET()}/${path}`, { method: "POST", headers: { "Content-Type": mime || "application/octet-stream", "x-upsert": String(replace), "Cache-Control": "private, max-age=3600" }, body: bytes as unknown as BodyInit });
  if (!r.ok) throw await storageError(r, "Saving the file");
}
/** The file's bytes as a stream, or null when it isn't there. */
export async function getObject(path: string) {
  const r = await call(`/object/authenticated/${BUCKET()}/${path}`);
  if (r.status === 400 || r.status === 404) { await r.body?.cancel(); return null; }
  if (!r.ok) throw await storageError(r, "Reading the file");
  return r.body;
}
export async function removeObjects(paths: string[]) {
  if (!paths.length || !storageOn()) return;
  for (let i = 0; i < paths.length; i += 500) {
    const r = await call(`/object/${BUCKET()}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: paths.slice(i, i + 500) }) });
    if (!r.ok) throw await storageError(r, "Removing files");
  }
}

/**
 * Deletes file rows and then their stored bytes. Call it after the database change it belongs to
 * has been committed, so a rolled-back change never loses a file.
 */
export async function deleteFiles(db: DB, schoolId: string | null, ids: string[]) {
  if (!ids.length) return;
  const where = and(inArray(s.files.id, ids), schoolId ? eq(s.files.schoolId, schoolId) : sql`${s.files.schoolId} is null`);
  const gone = await db.delete(s.files).where(where).returning({ id: s.files.id, schoolId: s.files.schoolId, size: s.files.size, stored: sql<boolean>`length(${s.files.data}) = 0` });
  await removeObjects(gone.filter((f) => f.stored && f.size > 0).map((f) => storagePath(f.schoolId, f.id))).catch((e) => console.error("Stored files were left behind:", e));
}

/** Paths of every stored file of a school, to clear its storage before the school is deleted. */
export async function storedPathsOf(db: DB, schoolId: string) {
  const rows = await db.select({ id: s.files.id }).from(s.files).where(and(eq(s.files.schoolId, schoolId), sql`length(${s.files.data}) = 0`, sql`${s.files.size} > 0`));
  return rows.map((f) => storagePath(schoolId, f.id));
}
