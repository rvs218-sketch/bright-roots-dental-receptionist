import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { get, put } from "@vercel/blob";

const __dirname = dirname(fileURLToPath(import.meta.url));
const useBlob = Boolean(
  process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN,
);
const dataDir =
  process.env.DATA_DIR || (useBlob ? "/tmp/clinic-data" : join(__dirname, "..", "data"));
const dbPath = join(dataDir, "clinic.db");
const BLOB_NAME = "clinic.db";

mkdirSync(dataDir, { recursive: true });

async function restoreFromBlob() {
  if (!useBlob) return;
  try {
    const result = await get(BLOB_NAME, { access: "private", useCache: false });
    if (!result?.stream) return;
    const buffer = Buffer.from(await new Response(result.stream).arrayBuffer());
    if (buffer.length > 0) writeFileSync(dbPath, buffer);
  } catch (error) {
    console.warn("[db] Blob restore failed:", error?.message || error);
  }
}

await restoreFromBlob();

export const db = new DatabaseSync(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    question TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('needs human', 'urgent', 'resolved')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('patient', 'assistant', 'staff')),
    content TEXT NOT NULL,
    source TEXT,
    ticket_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS staff (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS staff_sessions (
    id TEXT PRIMARY KEY,
    staff_id INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
`);

// Migration: patient session tokens (one patient cannot read another's chat).
const sessionColumns = db.prepare("PRAGMA table_info(sessions)").all();
if (!sessionColumns.some((column) => column.name === "token_hash")) {
  db.exec("ALTER TABLE sessions ADD COLUMN token_hash TEXT");
}

export async function persistDb() {
  if (!useBlob) return;
  try {
    await put(BLOB_NAME, readFileSync(dbPath), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/octet-stream",
    });
  } catch (error) {
    console.warn("[db] Blob persist failed:", error?.message || error);
  }
}
