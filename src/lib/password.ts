import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
const scrypt = promisify(scryptCb) as (p: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await scrypt(password.normalize("NFKC"), salt, 64)).toString("hex")}`;
}
export async function verifyPassword(password: string, stored: string) {
  const [salt, key] = stored.split(":"); if (!key) return false; // a login that has no password yet
  const expected = Buffer.from(key, "hex");
  return timingSafeEqual(await scrypt(password.normalize("NFKC"), Buffer.from(salt, "hex"), 64), expected);
}
