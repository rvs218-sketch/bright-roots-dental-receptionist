import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;

const __dirname = dirname(fileURLToPath(import.meta.url));
const databaseUrl = process.env.DATABASE_URL;
const usePostgres = Boolean(databaseUrl);
const dataDir = process.env.DATA_DIR || join(__dirname, "..", "data");
const dbPath = join(dataDir, "clinic.db");

let localDb = null;
let pool = null;

if (usePostgres) {
  pool = new Pool({
    connectionString: databaseUrl,
    ssl:
      process.env.PGSSL === "false" ? false : { rejectUnauthorized: false },
  });
} else {
  mkdirSync(dataDir, { recursive: true });
  localDb = new DatabaseSync(dbPath);
}

const SQLITE_SCHEMA = `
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

const POSTGRES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    token_hash TEXT
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id SERIAL PRIMARY KEY,
    session_id TEXT NOT NULL,
    question TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('needs human', 'urgent', 'resolved')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMPTZ
  );

  CREATE TABLE IF NOT EXISTS messages (
    id SERIAL PRIMARY KEY,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('patient', 'assistant', 'staff')),
    content TEXT NOT NULL,
    source TEXT,
    ticket_id INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS staff (
    id SERIAL PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS staff_sessions (
    id TEXT PRIMARY KEY,
    staff_id INTEGER NOT NULL,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL
  );
`;

function normalize(value) {
  return typeof value === "bigint" ? Number(value) : value;
}

function toPg(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

async function execStatements(sql) {
  if (usePostgres) {
    const statements = sql
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean);
    for (const statement of statements) {
      await pool.query(statement);
    }
    return;
  }
  localDb.exec(sql);
}

await execStatements(usePostgres ? POSTGRES_SCHEMA : SQLITE_SCHEMA);

const sessionColumns = usePostgres
  ? (
      await pool.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sessions'",
      )
    ).rows.map((row) => ({ name: row.column_name }))
  : localDb.prepare("PRAGMA table_info(sessions)").all();

if (!sessionColumns.some((column) => column.name === "token_hash")) {
  await execStatements("ALTER TABLE sessions ADD COLUMN token_hash TEXT;");
}

export const db = {
  prepare(sql) {
    return {
      async get(...args) {
        if (usePostgres) {
          const result = await pool.query(toPg(sql), args);
          return result.rows[0] ?? null;
        }
        return localDb.prepare(sql).get(...args) ?? null;
      },
      async all(...args) {
        if (usePostgres) {
          const result = await pool.query(toPg(sql), args);
          return result.rows;
        }
        return localDb.prepare(sql).all(...args);
      },
      async run(...args) {
        if (usePostgres) {
          const result = await pool.query(toPg(sql), args);
          return {
            changes: result.rowCount,
            lastInsertRowid: result.rows[0]?.id ?? null,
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

export { usePostgres };
