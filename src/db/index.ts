import path from "node:path";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import { createHash } from "node:crypto";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export * as s from "./schema";
export type DB = PgDatabase<any, typeof schema>;

/**
 * One database, two ways to run it:
 *  - DATABASE_URL set   -> a normal PostgreSQL server (use this in production)
 *  - DATABASE_URL empty -> PostgreSQL embedded in this process, stored in .data/ (nothing to install)
 * Migrations in ./drizzle are applied on first use in both cases.
 */
async function connect(): Promise<DB> {
  const migrationsFolder = path.join(process.cwd(), "drizzle");
  const url = process.env.DATABASE_URL;

  if (url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const { sql } = await import("drizzle-orm");
    const pool = new Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL ?? 10) });
    const db = drizzle(pool, { schema });
    // Several servers may boot together: let one migrate at a time.
    const gate = await pool.connect();
    try {
      await drizzle(gate).execute(sql`select pg_advisory_lock(727001)`);
      await migrate(db, { migrationsFolder });
    } finally {
      await drizzle(gate).execute(sql`select pg_advisory_unlock(727001)`);
      gate.release();
    }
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
