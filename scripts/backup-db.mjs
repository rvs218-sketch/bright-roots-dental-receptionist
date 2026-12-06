import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir =
  process.env.DATA_DIR || join(__dirname, "..", "server", "data");
const dbPath = join(dataDir, "clinic.db");
const backupDir =
  process.env.BACKUP_DIR ||
  (process.env.DATA_DIR
    ? join(process.env.DATA_DIR, "backups")
    : join(__dirname, "..", "backups"));
const keep = Number(process.env.BACKUP_KEEP || 7);

mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const destination = join(backupDir, `clinic-${stamp}.db`);

const db = new DatabaseSync(dbPath);
db.exec(`VACUUM INTO '${destination.replace(/'/g, "''")}'`);
db.close();

const backups = readdirSync(backupDir)
  .filter((file) => file.startsWith("clinic-") && file.endsWith(".db"))
  .sort();

while (backups.length > keep) {
  unlinkSync(join(backupDir, backups.shift()));
}

console.log(`Backup written: ${destination}`);
console.log(`Backups kept: ${Math.min(backups.length, keep)}`);
