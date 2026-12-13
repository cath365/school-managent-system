/* Puts a backup made by scripts/backup.ts into an EMPTY database. It refuses one that already has a school or a login.
   node scripts/run.mjs tsx --require ./tests/setup.cjs scripts/restore.ts <backup.gz>
   With DATABASE_URL set it fills that database; otherwise a local one in PGLITE_DIR (or .data/db). */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { sql } from "drizzle-orm";
import { getDb, type DB } from "../src/db";
import { putObject, storageOn } from "../src/lib/storage";

const file = process.argv[2]; if (!file || !existsSync(file)) { console.error("Give the backup file: restore.ts <school-backup-….gz>"); process.exit(1); }
const lines = gunzipSync(readFileSync(file)).toString("utf8").split("\n"); const head = JSON.parse(lines[0]); if (head.kind !== "school-backup") throw new Error("This is not a school backup.");
const db = await getDb(); const rowsOf = async (d: DB, q: ReturnType<typeof sql>) => ((await d.execute(q)) as unknown as { rows: any[] }).rows; const name = (x: string) => sql.raw(`"${x.replace(/"/g, '""')}"`);
const [{ n }] = await rowsOf(db, sql`select (select count(*) from schools)::int + (select count(*) from users)::int as n`);
if (n) { console.error("This database already has schools or logins in it. A backup is only put into an empty one, so nothing was changed."); process.exit(1); }

await db.transaction(async (tx) => {
  const t = tx as unknown as DB;
  // The links between tables are taken off while loading, then put back, which also checks every one of them
  const links = await rowsOf(t, sql`select conrelid::regclass::text as tbl, conname as name, pg_get_constraintdef(oid) as def from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace`);
  for (const l of links) await t.execute(sql`alter table ${sql.raw(l.tbl)} drop constraint ${name(l.name)}`);
  for (let i = 1; i < lines.length;) {
    const part: { table: string; columns: string[]; rows: number } = JSON.parse(lines[i++]); const rows = lines.slice(i, i + part.rows); i += part.rows;
    if (rows.length !== part.rows) throw new Error(`The backup is cut short at ${part.table}.`);
    const has = new Set((await rowsOf(t, sql`select column_name::text c from information_schema.columns where table_schema = 'public' and table_name = ${part.table}`)).map((r) => r.c));
    const lost = part.columns.filter((c) => !has.has(c)); if (lost.length) throw new Error(`This version of the system has no place for ${part.table}: ${lost.join(", ")}. Use the version the backup was made with.`);
    await t.execute(sql`delete from ${name(part.table)}`); const cols = sql.join(part.columns.map(name), sql`, `);
    for (let k = 0; k < rows.length; k += 500) await t.execute(sql`insert into ${name(part.table)} (${cols}) select ${cols} from json_populate_recordset(null::${name(part.table)}, ${`[${rows.slice(k, k + 500).join(",")}]`}::json)`);
    const [c] = await rowsOf(t, sql`select count(*)::int as n from ${name(part.table)}`); if (c.n !== part.rows) throw new Error(`${part.table}: ${c.n} of ${part.rows} records arrived.`);
  }
  for (const l of links) await t.execute(sql`alter table ${sql.raw(l.tbl)} add constraint ${name(l.name)} ${sql.raw(l.def)}`);
});

// Uploaded files, from the folder next to the backup
let files = 0, missing = 0;
for (const f of await rowsOf(db, sql`select id, school_id as school, mime from files where size > 0 and length(data) = 0`)) {
  const rel = `${f.school ?? "platform"}/${f.id}`; const from = path.join(path.dirname(path.resolve(file)), "files", rel); if (!existsSync(from)) { missing++; continue; }
  const bytes = new Uint8Array(readFileSync(from));
  if (storageOn()) await putObject(rel, bytes, f.mime, true); else await db.execute(sql`update files set data = decode(${Buffer.from(bytes).toString("hex")}, 'hex') where id = ${f.id}`);
  files++;
}
console.log(`Restored the backup of ${head.madeAt}: ${head.counts.schools} school(s), ${head.counts.students} student(s), ${Object.values(head.counts as Record<string, number>).reduce((a, b) => a + b, 0)} records and ${files} uploaded file(s).${missing ? ` ${missing} uploaded file(s) were not in the backup folder.` : ""}`);
process.exit(0);
