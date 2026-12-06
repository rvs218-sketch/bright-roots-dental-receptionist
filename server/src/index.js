import express from "express";
import cors from "cors";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";
import { handleMessage } from "./engine.js";
import {
  authenticateStaff,
  createStaffSession,
  destroyStaffSession,
  getStaffBySession,
  hashToken,
  seedStaff,
} from "./auth.js";

const app = express();
const PORT = process.env.PORT || 4000;
const HOST = process.env.HOST || "0.0.0.0";
const STATUSES = ["needs human", "urgent", "resolved"];
const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{16,200}$/;

const __dirname = dirname(fileURLToPath(import.meta.url));
const clientDist = join(__dirname, "..", "..", "client", "dist");

if (process.env.TRUST_PROXY === "true" || process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}
app.disable("x-powered-by");

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Permissions-Policy",
    "geolocation=(), microphone=(), camera=()",
  );
  if (useSecureCookie()) {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    );
  }
  if (process.env.NODE_ENV === "production") {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    );
  }
  next();
});

app.use(cors({ origin: false }));
app.use(express.json({ limit: "16kb" }));

if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
}

await seedStaff();

function useSecureCookie() {
  if (process.env.COOKIE_SECURE === "false") return false;
  if (process.env.COOKIE_SECURE === "true") return true;
  return process.env.NODE_ENV === "production";
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function setStaffCookie(res, token, maxAgeSeconds) {
  const parts = [
    `staff_session=${token}`,
    "HttpOnly",
    "SameSite=Strict",
    "Path=/",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (useSecureCookie()) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

function clearStaffCookie(res) {
  const parts = ["staff_session=", "HttpOnly", "SameSite=Strict", "Path=/", "Max-Age=0"];
  if (useSecureCookie()) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

function isValidSessionId(value) {
  return typeof value === "string" && SESSION_ID_RE.test(value);
}

function isValidToken(value) {
  return typeof value === "string" && TOKEN_RE.test(value);
}

function readText(value, max) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text.length < 1 || text.length > max) return null;
  return text;
}

const requireStaff = asyncHandler(async (req, res, next) => {
  const token = readCookie(req, "staff_session");
  const staff = await getStaffBySession(token);
  if (!staff) {
    return res.status(401).json({ error: "authentication required" });
  }
  req.staff = staff;
  next();
});

function sameOrigin(req, res, next) {
  const origin = req.get("origin");
  if (!origin) return next();
  // Vite dev serves the UI on another port; keep that workflow usable.
  if (process.env.NODE_ENV !== "production") return next();

  const host = req.get("host");
  const allowed = process.env.APP_ORIGIN;
  try {
    const originHost = new URL(origin).host;
    if (originHost === host || (allowed && origin === allowed)) {
      return next();
    }
  } catch {
    // fall through
  }
  return res.status(403).json({ error: "invalid origin" });
}

const loginHits = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;

function loginKey(req) {
  return req.ip || req.socket.remoteAddress || "unknown";
}

function loginRateLimit(req, res, next) {
  const entry = loginHits.get(loginKey(req));
  if (entry && entry.count >= LOGIN_MAX_FAILURES && Date.now() <= entry.reset) {
    return res
      .status(429)
      .json({ error: "too many login attempts, please try later" });
  }
  next();
}

function recordFailedLogin(req) {
  const key = loginKey(req);
  const now = Date.now();
  const entry = loginHits.get(key);
  if (!entry || now > entry.reset) {
    loginHits.set(key, { count: 1, reset: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailedLogins(req) {
  loginHits.delete(loginKey(req));
}

async function authorizePatientSession(sessionId, token, { create }) {
  const tokenHash = hashToken(token);
  const row = await db
    .prepare("SELECT token_hash FROM sessions WHERE id = ?")
    .get(sessionId);

  if (!row) {
    if (!create) return false;
    await db
      .prepare("INSERT INTO sessions (id, token_hash) VALUES (?, ?)")
      .run(sessionId, tokenHash);
    return true;
  }

  if (!row.token_hash) {
    await db
      .prepare("UPDATE sessions SET token_hash = ? WHERE id = ?")
      .run(tokenHash, sessionId);
    return true;
  }

  return row.token_hash === tokenHash;
}

async function insertMessage(sessionId, role, content, source, ticketId) {
  await db
    .prepare(
      "INSERT INTO messages (session_id, role, content, source, ticket_id) VALUES (?, ?, ?, ?, ?)",
    )
    .run(sessionId, role, content, source ?? null, ticketId ?? null);
}

app.get(
  "/api/health",
  asyncHandler(async (_req, res) => {
    try {
      await db.prepare("SELECT 1").get();
      res.json({
        ok: true,
        service: "dental-clinic-api",
        time: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ ok: false, service: "dental-clinic-api" });
    }
  }),
);

app.post(
  "/api/chat",
  asyncHandler(async (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === "string" ? req.body.sessionId : "";
    const sessionToken =
      req.get("x-session-token") || req.body?.sessionToken || "";
    const message = readText(req.body?.message, 2000);

    if (!isValidSessionId(sessionId)) {
      return res.status(400).json({ error: "invalid session id" });
    }
    if (!sessionToken) {
      return res.status(401).json({ error: "session token required" });
    }
    if (!isValidToken(sessionToken)) {
      return res.status(400).json({ error: "invalid session token" });
    }
    if (!message) {
      return res
        .status(400)
        .json({ error: "message is required (1-2000 chars)" });
    }
    if (!(await authorizePatientSession(sessionId, sessionToken, { create: true }))) {
      return res.status(403).json({ error: "invalid session token" });
    }

    await insertMessage(sessionId, "patient", message, null, null);

    const result = await handleMessage(message);

    let ticketId = null;
    if (result.ticket) {
      const inserted = await db
        .prepare(
          "INSERT INTO tickets (session_id, question, status) VALUES (?, ?, ?) RETURNING id",
        )
        .get(sessionId, result.ticket.question, result.ticket.status);
      ticketId = Number(inserted.id);
    }

    await insertMessage(
      sessionId,
      "assistant",
      result.reply,
      result.source,
      ticketId,
    );

    res.json({
      sessionId,
      reply: result.reply,
      source: result.source,
      ticketId,
      status: result.ticket?.status ?? null,
    });
  }),
);

app.get(
  "/api/conversations/:sessionId/messages",
  asyncHandler(async (req, res) => {
    const sessionId = req.params.sessionId;
    const sessionToken = req.get("x-session-token") || "";

    if (!isValidSessionId(sessionId)) {
      return res.status(400).json({ error: "invalid session id" });
    }
    if (!sessionToken) {
      return res.status(401).json({ error: "session token required" });
    }
    if (!isValidToken(sessionToken)) {
      return res.status(400).json({ error: "invalid session token" });
    }
    if (!(await authorizePatientSession(sessionId, sessionToken, { create: true }))) {
      return res.status(403).json({ error: "invalid session token" });
    }

    const rows = await db
      .prepare(
        "SELECT id, role, content, source, ticket_id, created_at FROM messages WHERE session_id = ? ORDER BY id ASC",
      )
      .all(sessionId);
    res.json({ messages: rows });
  }),
);

app.post(
  "/api/staff/login",
  sameOrigin,
  loginRateLimit,
  asyncHandler(async (req, res) => {
    const username = readText(req.body?.username, 100);
    const password =
      typeof req.body?.password === "string" && req.body.password.length <= 200
        ? req.body.password
        : "";

    if (!username || !password) {
      return res.status(400).json({ error: "username and password required" });
    }

    const staff = await authenticateStaff(username, password);
    if (!staff) {
      recordFailedLogin(req);
      return res.status(401).json({ error: "invalid credentials" });
    }

    clearFailedLogins(req);
    const session = await createStaffSession(staff.id);
    setStaffCookie(res, session.token, session.maxAgeSeconds);
    res.json({
      ok: true,
      username: staff.username,
      expiresAt: new Date(session.expiresAt).toISOString(),
    });
  }),
);

app.post(
  "/api/staff/logout",
  sameOrigin,
  asyncHandler(async (req, res) => {
    const token = readCookie(req, "staff_session");
    await destroyStaffSession(token);
    clearStaffCookie(res);
    res.json({ ok: true });
  }),
);

app.get("/api/staff/me", requireStaff, (req, res) => {
  res.json({ ok: true, username: req.staff.username });
});

app.get(
  "/api/tickets",
  requireStaff,
  asyncHandler(async (_req, res) => {
    const tickets = await db
      .prepare(
        `SELECT id, session_id, question, status, created_at, updated_at, resolved_at
         FROM tickets
         ORDER BY CASE status WHEN 'urgent' THEN 0 WHEN 'needs human' THEN 1 ELSE 2 END, id DESC`,
      )
      .all();

    const replyStmt = db.prepare(
      "SELECT id, content, created_at FROM messages WHERE ticket_id = ? AND role = 'staff' ORDER BY id ASC",
    );

    const withReplies = await Promise.all(
      tickets.map(async (ticket) => ({
        ...ticket,
        staffReplies: await replyStmt.all(ticket.id),
      })),
    );

    res.json({ tickets: withReplies });
  }),
);

app.post(
  "/api/tickets/:id/reply",
  requireStaff,
  sameOrigin,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const message = readText(req.body?.message, 2000);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "invalid ticket id" });
    }
    if (!message) {
      return res.status(400).json({ error: "reply is required (1-2000 chars)" });
    }

    const ticket = await db.prepare("SELECT * FROM tickets WHERE id = ?").get(id);
    if (!ticket) {
      return res.status(404).json({ error: "ticket not found" });
    }

    await insertMessage(ticket.session_id, "staff", message, "staff", id);
    await db
      .prepare(
        "UPDATE tickets SET status = 'resolved', updated_at = CURRENT_TIMESTAMP, resolved_at = CURRENT_TIMESTAMP WHERE id = ?",
      )
      .run(id);

    res.json({ ok: true, ticketId: id, status: "resolved" });
  }),
);

app.patch(
  "/api/tickets/:id",
  requireStaff,
  sameOrigin,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const status = req.body?.status;

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "invalid ticket id" });
    }
    if (!STATUSES.includes(status)) {
      return res
        .status(400)
        .json({ error: `status must be one of: ${STATUSES.join(", ")}` });
    }

    const ticket = await db.prepare("SELECT id FROM tickets WHERE id = ?").get(id);
    if (!ticket) {
      return res.status(404).json({ error: "ticket not found" });
    }

    await db
      .prepare(
        `UPDATE tickets
         SET status = ?, updated_at = CURRENT_TIMESTAMP, resolved_at = CASE WHEN ? = 'resolved' THEN CURRENT_TIMESTAMP ELSE NULL END
         WHERE id = ?`,
      )
      .run(status, status, id);

    res.json({ ok: true, ticketId: id, status });
  }),
);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "not found" });
});

// SPA fallback: serve the built client for any non-API route.
app.get(/^(?!\/api).*/, (_req, res) => {
  const indexFile = join(clientDist, "index.html");
  if (existsSync(indexFile)) {
    return res.sendFile(indexFile);
  }
  res
    .status(404)
    .send("Client build not found. Run `npm run build` before starting.");
});

app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ error: "request too large" });
  }
  if (err instanceof SyntaxError && "body" in err) {
    return res.status(400).json({ error: "invalid JSON" });
  }
  console.error("[server]", err?.message || err);
  res.status(500).json({ error: "server error" });
});

export { app };

if (!process.env.VERCEL) {
  app.listen(PORT, HOST, () => {
    console.log(`API listening on http://${HOST}:${PORT}`);
  });
}
