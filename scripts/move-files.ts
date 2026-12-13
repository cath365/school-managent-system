/* Moves files that are still kept inside the database over to file storage:
   node scripts/run.mjs tsx --require ./tests/setup.cjs scripts/move-files.ts
   Run it once after setting SUPABASE_URL and SUPABASE_SECRET_KEY. It is safe to run again: each file is
   copied first and only then emptied in the database, so a stop half way loses nothing. */
import { existsSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import { getDb, s } from "../src/db";
import { putObject, storageOn, storagePath } from "../src/lib/storage";

if (existsSync(".env")) process.loadEnvFile(".env");
if (!storageOn()) { console.error("File storage isn't set up. Add SUPABASE_URL and SUPABASE_SECRET_KEY to .env first."); process.exit(1); }

const db = await getDb();
const waiting = await db.select({ id: s.files.id }).from(s.files).where(sql`length(${s.files.data}) > 0`);
console.log(`${waiting.length} file(s) to move.`);
let moved = 0, failed = 0;
for (const { id } of waiting) {
  const [f] = await db.select().from(s.files).where(eq(s.files.id, id));
  if (!f || f.data.length === 0) continue;
  try {
    await putObject(storagePath(f.schoolId, f.id), new Uint8Array(f.data), f.mime, true);
    // Only empty it if nobody changed the file in the meantime
    await db.update(s.files).set({ data: new Uint8Array(0), size: f.data.length }).where(and(eq(s.files.id, f.id), sql`length(${s.files.data}) = ${f.data.length}`));
    moved++;
  } catch (e) { failed++; console.error(`Could not move ${f.name} (${f.id}):`, e instanceof Error ? e.message : e); }
}
console.log(`Moved ${moved}.${failed ? ` ${failed} could not be moved; run this again to retry them.` : ""}`);
process.exit(failed ? 1 : 0);
