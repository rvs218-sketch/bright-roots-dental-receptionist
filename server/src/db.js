import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client/web";

const __dirname = dirname(fileURLToPath(import.meta.url));
const tursoUrl = process.env.TURSO_DATABASE_URL;
const isRemote = Boolean(tursoUrl);
const dataDir = process.env.DATA_DIR || join(__dirname, "..", "data");
const dbPath = join(dataDir, "clinic.db");

let localDb = null;
let remote = null;

if (isRemote) {
  remote = createClient({
    url: tursoUrl,
    authToken: process.env.TURSO_AUTH_TOKEN,
  });
} else {
  mkdirSync(dataDir, { recursive: true });
  localDb = new DatabaseSync(dbPath);
}

const SCHEMA = `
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
`;

function normalize(value) {
  return typeof value === "bigint" ? Number(value) : value;
}

async function execStatements(sql) {
  if (isRemote) {
    const statements = sql
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean);
    for (const statement of statements) {
      await remote.execute(statement);
    }
    return;
  }
  localDb.exec(sql);
}

await execStatements(SCHEMA);

const sessionColumns = isRemote
  ? (await remote.execute("PRAGMA table_info(sessions)")).rows
  : localDb.prepare("PRAGMA table_info(sessions)").all();

if (!sessionColumns.some((column) => column.name === "token_hash")) {
  await execStatements("ALTER TABLE sessions ADD COLUMN token_hash TEXT;");
}

export const db = {
  prepare(sql) {
    return {
      async get(...args) {
        if (isRemote) {
          const result = await remote.execute({ sql, args });
          return result.rows[0] ?? null;
        }
        return localDb.prepare(sql).get(...args) ?? null;
      },
      async all(...args) {
        if (isRemote) {
          const result = await remote.execute({ sql, args });
          return result.rows;
        }
        return localDb.prepare(sql).all(...args);
      },
      async run(...args) {
        if (isRemote) {
          const result = await remote.execute({ sql, args });
          return {
            changes: normalize(result.rowsAffected),
            lastInsertRowid: normalize(result.lastInsertRowid),
          };
        }
        const result = localDb.prepare(sql).run(...args);
        return {
          changes: normalize(result.changes),
          lastInsertRowid: normalize(result.lastInsertRowid),
        };
      },
    };
  },
  async exec(sql) {
    await execStatements(sql);
  },
};

export { isRemote };
