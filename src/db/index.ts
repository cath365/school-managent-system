import path from "node:path";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import { createHash } from "node:crypto";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { connection } from "./tls";

export * as s from "./schema";
export type DB = PgDatabase<any, typeof schema>;

/**
 * One database, two ways to run it:
 *  - DATABASE_URL set   -> a normal PostgreSQL server (use this in production)
 *  - DATABASE_URL empty -> PostgreSQL embedded in this process, stored in .data/ (nothing to install)
 * Migrations in ./drizzle are applied on first use in both cases.
 *
 * DATABASE_URL may be a pooler in transaction mode (Supabase port 6543), which serverless hosts need.
 * Migrating holds a lock for a whole session, so it uses DATABASE_MIGRATE_URL (a session-mode address)
 * when that is set, and only when a migration is actually waiting.
 */
async function connect(): Promise<DB> {
  const migrationsFolder = path.join(process.cwd(), "drizzle");
  const url = process.env.DATABASE_URL;

  if (url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const pool = new Pool({ ...connection(url), max: Number(process.env.DATABASE_POOL ?? 10) });
    const db = drizzle(pool, { schema });
    if (await migrationWaiting(pool, migrationsFolder)) await migrateLocked(process.env.DATABASE_MIGRATE_URL || url, migrationsFolder);
    return db as unknown as DB;
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "db");
  const inMemory = dir === "memory";
  if (!inMemory) await lock(dir);
  const client = inMemory ? new PGlite() : new PGlite(dir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  return db as unknown as DB;
}

/** True when ./drizzle holds a migration newer than the last one this database applied. */
async function migrationWaiting(pool: import("pg").Pool, folder: string) {
  const journal: { entries: { when: number }[] } = JSON.parse(fs.readFileSync(path.join(folder, "meta", "_journal.json"), "utf8"));
  const newest = Math.max(...journal.entries.map((e) => e.when));
  const applied = await pool.query("select max(created_at) as at from drizzle.__drizzle_migrations")
    .then((r) => Number(r.rows[0]?.at ?? 0), () => 0); // no table yet: nothing applied
  return applied < newest;
}

/** Applies waiting migrations. Several servers may boot together, so one migrates at a time. */
async function migrateLocked(url: string, folder: string) {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const pool = new Pool({ ...connection(url), max: 2 });
  try {
    const gate = await pool.connect();
    try {
      await gate.query("select pg_advisory_lock(727001)");
      await migrate(drizzle(pool), { migrationsFolder: folder });
    } finally {
      await gate.query("select pg_advisory_unlock(727001)");
      gate.release();
    }
  } finally {
    await pool.end(); // frees the session-mode connection straight away
  }
}

/**
 * The embedded database allows one process at a time; two would corrupt it.
 * The lock is a local socket, because the system frees it even after a crash or a power cut.
 */
async function lock(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const id = createHash("sha256").update(path.resolve(dir).toLowerCase()).digest("hex").slice(0, 16);
  const windows = process.platform === "win32"; const address = windows ? `\\\\.\\pipe\\school-db-${id}` : path.join(os.tmpdir(), `school-db-${id}.sock`);
  const listen = () => new Promise<boolean>((done, fail) => {
    const server = net.createServer((c) => c.destroy());
    server.once("error", (e: NodeJS.ErrnoException) => (e.code === "EADDRINUSE" || e.code === "EACCES" ? done(false) : fail(e)));
    server.listen(address, () => { server.unref(); done(true); });
  });
  if (await listen()) return;
  // Elsewhere than Windows the socket file outlives a crash: if nobody answers, it is a leftover.
  const answered = windows || await new Promise<boolean>((done) => { const c = net.connect(address, () => { c.destroy(); done(true); }); c.once("error", () => done(false)); });
  if (!answered) { fs.rmSync(address, { force: true }); if (await listen()) return; }
  throw new Error("The local database is already in use. Stop the running app first, then try again.");
}

const g = globalThis as unknown as { __db?: Promise<DB> };
export function getDb(): Promise<DB> {
  g.__db ??= connect().catch((e) => { g.__db = undefined; throw e; });
  return g.__db;
}
