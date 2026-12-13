/* Creates (or resets) the platform owner: npm run create-owner -- you@example.com "Your Name" */
import { randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { getDb, s } from "../src/db";
import { hashPassword } from "../src/lib/password";
import { ensurePlans } from "../src/lib/setup";

const [email, name = "Platform owner"] = process.argv.slice(2);
if (!email || !/^[^\s@]+@[^\s@]+$/.test(email)) { console.error('Usage: npm run create-owner -- you@example.com "Your Name"'); process.exit(1); }
const db = await getDb(); const login = email.toLowerCase(); const password = process.env.OWNER_PASSWORD || randomBytes(9).toString("base64url"); const passwordHash = await hashPassword(password);
await db.insert(s.platformSettings).values({ id: 1, supportEmail: login }).onConflictDoNothing(); await ensurePlans(db);
const [old] = await db.select().from(s.users).where(and(eq(s.users.login, login), isNull(s.users.schoolId)));
if (old) { await db.update(s.users).set({ passwordHash, active: true }).where(eq(s.users.id, old.id)); await db.delete(s.userSessions).where(eq(s.userSessions.userId, old.id)); }
else await db.insert(s.users).values({ login, name, role: "owner", passwordHash });
console.log(`\nOwner ${old ? "password reset" : "created"}.\n  Login:    ${login}\n  Password: ${process.env.OWNER_PASSWORD ? "(from OWNER_PASSWORD)" : password}\n\nSign in at /login and change the password under Settings.\n`);
process.exit(0);
