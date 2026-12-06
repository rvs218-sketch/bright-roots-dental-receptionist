import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

export const BASE = process.env.BASE_URL || "http://127.0.0.1:4000";

export function readEnv() {
  const path = process.env.ENV_FILE || join(__dirname, "..", "server", ".env");
  const env = {};
  let text = "";
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return env;
  }
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

function readSessionCookie(response) {
  const setCookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie")];
  const raw = setCookies.filter(Boolean).join("; ");
  const match = raw.match(/staff_session=([^;]+)/);
  if (!match) throw new Error("no staff_session cookie in login response");
  return `staff_session=${match[1]}`;
}

export async function staffLogin(base = BASE, env = readEnv()) {
  const username = env.STAFF_USERNAME;
  const password = env.STAFF_PASSWORD;
  if (!username || !password) {
    throw new Error(
      "STAFF_USERNAME / STAFF_PASSWORD missing in server/.env (needed for tests)",
    );
  }
  const res = await fetch(`${base}/api/staff/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) throw new Error(`staff login failed with ${res.status}`);
  return { cookie: readSessionCookie(res), username };
}

export function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function newPatientSession(base = BASE) {
  const id = `test-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const token = randomToken();
  return { id, token, base };
}

export async function patientChat(session, message) {
  const res = await fetch(`${session.base}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-session-token": session.token,
    },
    body: JSON.stringify({
      sessionId: session.id,
      sessionToken: session.token,
      message,
    }),
  });
  return { status: res.status, body: await res.json() };
}

export async function patientMessages(session) {
  const res = await fetch(
    `${session.base}/api/conversations/${encodeURIComponent(session.id)}/messages`,
    { headers: { "x-session-token": session.token } },
  );
  return { status: res.status, body: await res.json() };
}

export async function staffTickets(base = BASE, cookie) {
  const res = await fetch(`${base}/api/tickets`, {
    headers: cookie ? { Cookie: cookie } : {},
  });
  return { status: res.status, body: await res.json() };
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
