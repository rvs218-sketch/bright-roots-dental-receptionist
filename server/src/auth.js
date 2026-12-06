import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { db } from "./db.js";

const SESSION_TTL_HOURS = Number(process.env.SESSION_TTL_HOURS || 8);
const SESSION_TTL_MS = SESSION_TTL_HOURS * 60 * 60 * 1000;

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== "string") return false;
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  try {
    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(hashHex, "hex");
    const actual = scryptSync(password, salt, expected.length);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export async function seedStaff() {
  const username = process.env.STAFF_USERNAME;
  const configuredHash = process.env.STAFF_PASSWORD_HASH;
  const plain = process.env.STAFF_PASSWORD;

  let passwordHash = configuredHash;
  if (!passwordHash && plain) passwordHash = hashPassword(plain);

  if (!username || !passwordHash) {
    console.warn(
      "[auth] Staff login disabled: set STAFF_USERNAME and STAFF_PASSWORD_HASH (or STAFF_PASSWORD).",
    );
    return;
  }

  const existing = await db
    .prepare("SELECT id FROM staff WHERE username = ?")
    .get(username);

  if (existing) {
    await db
      .prepare("UPDATE staff SET password_hash = ? WHERE id = ?")
      .run(passwordHash, existing.id);
  } else {
    await db
      .prepare("INSERT INTO staff (username, password_hash) VALUES (?, ?)")
      .run(username, passwordHash);
  }
}

export async function authenticateStaff(username, password) {
  const staff = await db
    .prepare("SELECT id, username, password_hash FROM staff WHERE username = ?")
    .get(username);
  if (!staff) return null;
  if (!verifyPassword(password, staff.password_hash)) return null;
  return { id: staff.id, username: staff.username };
}

export async function createStaffSession(staffId) {
  await cleanupStaffSessions();
  const token = randomBytes(32).toString("hex");
  const sessionId = hashToken(token);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  await db
    .prepare(
      "INSERT INTO staff_sessions (id, staff_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    )
    .run(sessionId, staffId, now, expiresAt);
  return { token, expiresAt, maxAgeSeconds: Math.floor(SESSION_TTL_MS / 1000) };
}

export async function getStaffBySession(token) {
  if (!token) return null;
  const sessionId = hashToken(token);
  const row = await db
    .prepare(
      `SELECT s.id, s.expires_at, u.id AS staff_id, u.username
       FROM staff_sessions s
       JOIN staff u ON u.id = s.staff_id
       WHERE s.id = ?`,
    )
    .get(sessionId);

  if (!row) return null;
  if (Number(row.expires_at) <= Date.now()) {
    await db.prepare("DELETE FROM staff_sessions WHERE id = ?").run(sessionId);
    return null;
  }
  return {
    sessionId: row.id,
    staffId: row.staff_id,
    username: row.username,
  };
}

export async function destroyStaffSession(token) {
  if (!token) return;
  await db
    .prepare("DELETE FROM staff_sessions WHERE id = ?")
    .run(hashToken(token));
}

export async function cleanupStaffSessions() {
  await db
    .prepare("DELETE FROM staff_sessions WHERE expires_at <= ?")
    .run(Date.now());
}

export { SESSION_TTL_HOURS };
