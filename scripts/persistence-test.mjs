import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  newPatientSession,
  patientChat,
  patientMessages,
  randomToken,
  sleep,
  staffLogin,
  staffTickets,
} from "./test-helpers.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverDir = join(__dirname, "..", "server");
const tempDataDir = mkdtempSync(join(tmpdir(), "clinic-persist-"));
const BASE = "http://127.0.0.1:4100";
const env = {
  ...process.env,
  PORT: "4100",
  HOST: "127.0.0.1",
  NODE_ENV: "test",
  COOKIE_SECURE: "false",
  DATA_DIR: tempDataDir,
  STAFF_USERNAME: "staff",
  STAFF_PASSWORD: `test-${randomToken()}`,
  SESSION_TTL_HOURS: "8",
};

const results = [];
function check(name, pass, detail = "") {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? "PASS" : "FAIL"} - ${name}${detail ? ` :: ${detail}` : ""}`);
}

function startServer() {
  const child = spawn(process.execPath, ["src/index.js"], {
    cwd: serverDir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => process.stdout.write(`[server] ${d}`));
  child.stderr.on("data", (d) => process.stderr.write(`[server] ${d}`));
  return child;
}

async function waitForHealth(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await sleep(300);
  }
  return false;
}

function stopServer(child) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    child.once("exit", finish);
    child.kill();
    setTimeout(() => {
      try {
        process.kill(child.pid, "SIGKILL");
      } catch {
        // already gone
      }
      finish();
    }, 4000);
  });
}

const creds = { STAFF_USERNAME: env.STAFF_USERNAME, STAFF_PASSWORD: env.STAFF_PASSWORD };
let server = startServer();
let ok = await waitForHealth();
check("Server starts with DATA_DIR and production-style env", ok, tempDataDir);

const { cookie } = await staffLogin(BASE, creds);
const session = await newPatientSession(BASE);
const chat = await patientChat(session, "Do you do Invisalign?");
check("Ticket created before restart", Number.isInteger(chat.body.ticketId), JSON.stringify(chat.body));

const dbFile = join(tempDataDir, "clinic.db");
check("SQLite file exists in DATA_DIR", existsSync(dbFile), dbFile);

await stopServer(server);
console.log("Server stopped; restarting with the same DATA_DIR...");

server = startServer();
ok = await waitForHealth();
check("Server restarts with the same DATA_DIR", ok, "");

const { cookie: cookie2 } = await staffLogin(BASE, creds);
const tickets = await staffTickets(BASE, cookie2);
const persisted = tickets.body.tickets?.find(
  (t) => t.id === chat.body.ticketId && /Invisalign/i.test(t.question),
);
check("Ticket persists after restart", Boolean(persisted), JSON.stringify(persisted));

const messages = await patientMessages(session);
check(
  "Chat messages persist after restart",
  messages.body.messages?.some((m) => /Invisalign/i.test(m.content)),
  `${messages.body.messages?.length ?? 0} messages`,
);

await stopServer(server);
rmSync(tempDataDir, { recursive: true, force: true });

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} persistence checks passed`);
if (failed.length) {
  console.log("FAILED:", failed.map((f) => f.name).join(" | "));
  process.exit(1);
}
