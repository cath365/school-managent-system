/* Saves a copy of the whole online database and every uploaded file to a folder on this computer.
   node scripts/run.mjs tsx scripts/backup.ts --env .env --out C:/Users/you/SchoolBackups
   It only reads: the database is opened in a read-only transaction. scripts/restore.ts puts a backup back. */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";
import { Client, types } from "pg";
import { connection } from "../src/db/tls";

const KEEP = 30; // backups to keep
const SKIP = new Set(["user_sessions"]); // who is signed in right now: not needed, and people just sign in again
const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const out = path.resolve(arg("out") ?? path.join(homedir(), "SchoolBackups")); const envFile = path.resolve(arg("env") ?? ".env");
const hide = (x: unknown) => String(x instanceof Error ? x.message || (x as any).code : x).replace(/postgres(ql)?:\/\/\S+/g, "(address)").replace(/sb_secret_\S+/g, "(key)");
const alarm = path.join(arg("alarm") ?? path.join(homedir(), "Desktop"), "SCHOOL BACKUP FAILED - read me.txt");
const log = (line: string) => { console.log(line); const f = path.join(out, "log.txt"); const old = existsSync(f) ? readFileSync(f, "utf8").split("\n").slice(-400).join("\n") : ""; writeFileSync(f, `${old}${new Date().toLocaleString("en-GB")}  ${line}\n`); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const env = () => { const e = parseEnv(readFileSync(envFile, "utf8")); if (!e.DATABASE_URL) throw new Error(`DATABASE_URL is missing in ${envFile}`); return e as Record<string, string>; };

async function database(e: Record<string, string>) {
  const c = new Client({ ...connection(e.DATABASE_URL), connectionTimeoutMillis: 30_000, query_timeout: 300_000 }); await c.connect();
  try {
    await c.query("begin transaction isolation level repeatable read read only"); // every table as it was at one moment
    const { rows: cols } = await c.query(`select c.table_name t, array_agg(c.column_name::text order by c.ordinal_position) cols from information_schema.columns c
      join information_schema.tables x on x.table_schema = c.table_schema and x.table_name = c.table_name and x.table_type = 'BASE TABLE' where c.table_schema = 'public' group by 1 order by 1`);
    const { rows: [{ at }] } = await c.query("select max(created_at)::text at from drizzle.__drizzle_migrations");
    const lines: string[] = []; const counts: Record<string, number> = {}; let files: { school: string | null; id: string }[] = [];
    for (const { t, cols: names } of cols as { t: string; cols: string[] }[]) {
      if (SKIP.has(t)) continue;
      // Kept as the text PostgreSQL wrote, so no amount or date is changed on the way
      const { rows } = await c.query({ text: `select row_to_json(x)::text j from public."${t}" x`, types: { getTypeParser: () => (v: string) => v } as unknown as typeof types });
      lines.push(JSON.stringify({ table: t, columns: names, rows: rows.length }), ...rows.map((r) => r.j)); counts[t] = rows.length;
    }
    if (counts.files) files = (await c.query("select school_id school, id from public.files where size > 0 and length(data) = 0")).rows;
    return { text: [JSON.stringify({ kind: "school-backup", version: 1, madeAt: new Date().toISOString(), migration: at, counts }), ...lines].join("\n"), counts, files };
  } finally { await c.end().catch(() => {}); }
}

/** Uploaded files are copied once each. One that was deleted online goes from here 35 days later. */
async function uploads(e: Record<string, string>, files: { school: string | null; id: string }[]) {
  const dir = path.join(out, "files"); let added = 0; const missing: string[] = []; const now = new Date(); const wanted = new Set<string>();
  for (const f of files) {
    const rel = `${f.school ?? "platform"}/${f.id}`; const to = path.join(dir, rel); wanted.add(path.resolve(to));
    if (existsSync(to)) { utimesSync(to, now, now); continue; }
    if (!e.SUPABASE_URL || !e.SUPABASE_SECRET_KEY) throw new Error("SUPABASE_URL or SUPABASE_SECRET_KEY is missing, so uploaded files can't be copied");
    const r = await fetch(`${e.SUPABASE_URL.replace(/\/+$/, "")}/storage/v1/object/authenticated/${e.FILES_BUCKET || "school-files"}/${rel}`, { headers: { apikey: e.SUPABASE_SECRET_KEY, Authorization: `Bearer ${e.SUPABASE_SECRET_KEY}` }, signal: AbortSignal.timeout(60_000) });
    if (r.status === 400 || r.status === 404) { await r.body?.cancel(); missing.push(f.id); continue; }
    if (!r.ok) throw new Error(`An uploaded file could not be copied (${r.status})`);
    mkdirSync(path.dirname(to), { recursive: true }); writeFileSync(`${to}.part`, Buffer.from(await r.arrayBuffer())); renameSync(`${to}.part`, to); added++;
  }
  if (existsSync(dir)) for (const school of readdirSync(dir)) for (const id of readdirSync(path.join(dir, school))) {
    const p = path.resolve(dir, school, id); if (!wanted.has(p) && Date.now() - statSync(p).mtimeMs > 35 * 86_400_000) rmSync(p);
  }
  return { added, missing };
}

async function run() {
  const e = env(); const { text, counts, files } = await database(e);
  if (!("schools" in counts) || !("users" in counts)) throw new Error("The database does not look like the school system");
  const name = `school-backup-${new Date().toLocaleString("sv-SE").replace(" ", "_").replace(/:/g, "")}.gz`; const to = path.join(out, name);
  writeFileSync(`${to}.part`, gzipSync(text, { level: 9 }));
  // Read it back from the disk before trusting it
  const sum = (x: string) => createHash("sha256").update(x).digest("hex"); if (sum(gunzipSync(readFileSync(`${to}.part`)).toString("utf8")) !== sum(text)) throw new Error("The backup could not be read back from the disk");
  renameSync(`${to}.part`, to);
  const up = await uploads(e, files);
  for (const old of readdirSync(out).filter((f) => /^school-backup-.*\.gz$/.test(f)).sort().slice(0, -KEEP)) rmSync(path.join(out, old));
  for (const old of readdirSync(out).filter((f) => f.endsWith(".part"))) rmSync(path.join(out, old));
  const n = Object.values(counts).reduce((a, b) => a + b, 0);
  log(`OK  ${name}: ${counts.schools} school(s), ${counts.students ?? 0} student(s), ${n} records, ${files.length} uploaded file(s) (${up.added} new), ${Math.ceil(statSync(to).size / 1024)} KB${up.missing.length ? `. ${up.missing.length} uploaded file(s) are listed but missing online` : ""}`);
}

mkdirSync(out, { recursive: true });
const tries = Number(arg("tries") ?? 4); let last: unknown;
for (let i = 1; i <= tries; i++) {
  try { await run(); rmSync(alarm, { force: true }); process.exit(0); }
  catch (err) { last = err; log(`Try ${i} of ${tries} failed: ${hide(err)}`); if (i < tries) await wait(60_000 * i); } // perhaps the internet is down
}
log("FAILED  No backup was made this time.");
writeFileSync(alarm, `The school system's backup did not work on ${new Date().toLocaleString("en-GB")}.\r\n\r\nReason: ${hide(last)}\r\n\r\nThe website itself is not affected. Earlier backups are still in ${out}\r\nCheck that the internet works. The next backup is tried tomorrow, and this note goes away by itself once one works.\r\n`);
process.exit(1);
