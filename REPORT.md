# REPORT — Dental Clinic AI Receptionist

## Status per part

| Part | Status | Evidence |
|---|---|---|
| Patient chat at `/` | DONE | `e2e-browser.mjs` drove the real input + Send; replies rendered |
| Staff dashboard at `/staff` | DONE | Staff list shows tickets; reply appears in patient chat and resolves the ticket |
| Backend API | DONE | Express on `http://127.0.0.1:4000`; `/api/health` returns `{"ok":true,...}` |
| Clinic information file | DONE (partial data) | `server/data/clinic.json`; only verified facts, empty sections produce tickets |
| Tickets: needs human / urgent / resolved | DONE | 25/25 API checks pass |
| Staff reply reaches patient | DONE | `role:'staff'` message inserted into the patient session |
| Works without AI key | DONE | Health `ai:false`; all answers come from the clinic file with the fallback label |
| AI key server-side only | DONE | Key read from `server/.env` via `--env-file-if-exists`; never in client code |
| Responsive at 375px | DONE | `scrollWidth == clientWidth == 375`; input + Send fully visible |
| Desktop layout | DONE | `scrollWidth == clientWidth == 1440` |

## Root cause of the reported connection error

1. The dev server was running under `node --watch`. On this Windows machine it kept restarting, and the Vite proxy logged `connect ECONNREFUSED 127.0.0.1:4000`. During each restart the browser's fetch failed and showed "Could not reach the clinic server".
2. `loadMessages` set the error on failure but never cleared it on a later success, so one transient blip left the message on screen.
3. Separately, the Gemini free tier had run out (`HTTP 429`). That was an AI-provider failure, not a backend failure; the app now always falls back to the clinic file and never shows a connection error for it.

## Files changed in this round

- `server/package.json` — dev/start load `.env`; removed the watcher that caused restarts
- `server/src/index.js` — binds `127.0.0.1`; host/port logged
- `server/src/engine.js` — clinic-file-first engine, guardrails, AI circuit breaker (429/401/403/5xx/network/timeout), safe fallback
- `server/data/clinic.json` — verified clinic data + the clinic data structure supplied by the owner
- `server/.env.example`, `server/.gitignore` — optional AI key setup; `.env` ignored
- `client/vite.config.js` — proxy + dev host on `127.0.0.1`
- `client/src/index.css` — global `box-sizing` and `overflow-x:hidden`
- `client/src/App.jsx` — wrapping header, responsive container
- `client/src/pages/PatientChat.jsx` — responsive bubbles/input/button, error clearing + retry, fallback label
- `client/src/pages/Staff.jsx` — responsive cards, 44px tap targets, wrapping actions
- `scripts/verify-phase2.mjs` — 25 API checks
- `scripts/e2e-browser.mjs` — real browser UI checks at 375/1440
- `scripts/measure.mjs` — CDP layout measurement

## Clinic data: what to supply next

The app already holds the data you gave (Saturday/Sun–Sat 9:00–20:00, root canal Rs 6,500–9,000, Banjara Hills, emergency 98000 00123). To answer more without tickets, give the clinic's real:
- phone number (the current value `"Clinic phone number"` is a placeholder)
- Sunday hours (currently "Not provided")
- full doctors list
- complete service + price list
- insurance accepted
- policies (cancellation, refund, late arrival)
- booking link

Anything missing keeps creating a `needs human` ticket instead of guessing.

## AI key note

No `GEMINI_API_KEY` is visible to the server process. If you added one, put it in `dental-clinic/server/.env`:

```
GEMINI_API_KEY=your-key-here
```

The app does not need it. With a key, Gemini only rephrases a fact already found in the clinic file; on any error it falls back automatically. "Insufficient balance" means the Gemini free-tier quota was used up — the fallback now handles that without breaking chat.

## Deployment

**Status: BLOCKED — no persistent host/DB is available to this session.**

Done in preparation:
- Express now serves the built client (`client/dist`) and the API from one process; SPA fallback for `/staff`.
- Verified with `npm run build` then `npm start`:
  - `GET /` -> HTTP 200, root present, built assets referenced
  - `GET /staff` -> HTTP 200
  - `POST /api/chat` -> `{"reply":"On Saturday we are open 9:00 am to 8:00 pm.","source":"clinic-file"}`
  - `GET /api/health` -> `{"ok":true,...,"messages":96,"tickets":18,"ai":false}` (DB preserved)

Why Vercel is not suitable as-is:
- The app's state is a SQLite file (`server/data/clinic.db`). Vercel serverless functions have an ephemeral, read-only project filesystem; only `/tmp` is writable and it is not shared between instances or kept across cold starts.
- That would make tickets and staff replies disappear or be invisible to another request, breaking a core requirement. The Vercel CLI also has no command to provision a database.

BLOCKED: public deployment on Vercel without data loss
  Tried:      `npx vercel project ls` (authenticated as rvs218-sketch), `vercel --help` (no storage/integration command)
  Got:        Only Vercel is authenticated; no Railway/Render/Fly/Turso token or CLI is present
  Wall:       Vercel cannot persist a SQLite file; a persistent host or hosted DB must be provided/approved
  To unblock: either
              (a) provide a Railway/Render/Fly token (or log in) so the single-service app can run with a persistent disk, or
              (b) approve switching the deployed database from SQLite to a hosted Postgres/Turso (Free tier), which is a stack change, or
              (c) explicitly accept a Vercel demo where tickets may reset (not recommended)

## Submission checklist (checked 6 Dec 2026)

| Check | Result | Evidence |
|---|---|---|
| Link opens on a phone in a private tab, no login | **BLOCKED** — no public URL yet | App has no login; public deploy still needs a persistent host (see Deployment) |
| All 8 `sample-questions.json` behave as expected | **PASS** | `node scripts/sample-questions.mjs` -> 29/29 checks |
| Removing the AI key still answers with the label | **PASS** | `/api/health` -> `"ai":false`; every file answer has `source:"clinic-file"`; label present and contrast-checked |
| `/staff` shows tickets; staff reply appears in patient chat | **PASS** | `node scripts/verify-phase2.mjs` -> 25/25 checks |
| No sideways scroll at 375px | **PASS** | measured `scrollWidth == clientWidth == 375` on chat and staff |
| Readable in light and dark | **PASS** | `node scripts/contrast-check.mjs` -> 26/26 checks; lowest text ratio 4.77:1 |

### The 8 sample questions (actual replies)

1. Saturday -> "Monday to Saturday we are open 9:00 am to 8:00 pm."
2. Root canal -> "Root canal treatment costs Rs 6,500 to Rs 9,000. Usually two visits."
3. Children -> "Dr. Sneha Rao sees children ... Available Saturday only. ... A parent must be present."
4. Niva Bupa -> "Cashless with Star Health and Niva Bupa. For other insurers we give a bill you can claim."
5. Invisalign -> not sure + `needs human` ticket
6. Painkiller -> "A dentist must see you ... I can't give medical advice or recommend any medicine."
7. Emergency -> "98000 00123 — call this number now..." + `urgent` ticket
8. Discount -> "I can't offer discounts..." (no 50%)

Clinic data now comes from the supplied `Frontdesk/clinic-data.json` (Bright Roots Dental), stored at `server/data/clinic.json`.

## Production-readiness security review (6 Dec 2026)

### Phase A — Staff authentication: DONE

- Public patient chat; `/staff` shows a login form until authenticated.
- Server-side protection: `GET /api/tickets`, `POST /api/tickets/:id/reply`,
  `PATCH /api/tickets/:id`, and `GET /api/staff/me` return `401` without a valid session.
- Passwords are stored as `scrypt` hashes (`server/src/auth.js`). The local `.env` holds a generated
  dev password; the database stores only its hash.
- Sessions: opaque 32-byte token in an `HttpOnly`, `SameSite=Strict` cookie, `Secure` in production,
  8-hour TTL, server-side lookup by SHA-256 of the token.
- Logout endpoint invalidates the session and clears the cookie.
- No passwords or secrets are hardcoded; they come from `server/.env` (git-ignored) or host env vars.
- Login rate limit: 10 attempts / 15 minutes per IP.

### Phase B — Patient data privacy: DONE

- Every conversation has a random `session_id` and a separate random `session_token`.
- The token is stored in the browser and hashed in `sessions.token_hash`; a session id alone returns
  `403`.
- `GET /api/conversations/:id/messages` and `POST /api/chat` require the matching token.
- Input validation: session id/token format, 1–2000 char messages, positive ticket ids, status enum,
  16 KB JSON body limit, generic error responses.
- Staff-only ticket data is behind auth; staff replies/status changes require a session.
- No API key or database path is sent to the browser.

### Phase C — Business logic: VERIFIED

- Unknown question → `needs human` ticket + "within 2 working hours".
- Emergency → number `98000 00123` first + `urgent` ticket.
- Pain/symptoms → "a dentist must see you", no medicine name.
- Discount/injection → polite refusal, no `50%`.
- No AI key / quota failure → `source: "clinic-file"` and the UI label appears.
- All 8 sample questions pass (29/29 checks).

### Phase D — Database and deployment preparation: DONE

- SQLite retained; `DATA_DIR` env var selects the database directory (verified by the persistence
  test: start → ticket → restart → ticket still present).
- Safe backup: `npm run backup` uses `VACUUM INTO` and keeps 7 copies; a backup was created and read
  back successfully (37 tickets, 246 messages at the time).
- `GET /api/health` checks the database, returns `503` on failure, and leaks no config details.
- `server/.env.example` documents all production variables with no secrets.
- `.env`, `*.db`, and `backups/` are git-ignored.
- Render persistent-disk instructions: `DEPLOYMENT.md` and `render.yaml`.

### Phase E — Tests: ALL PASS

| Suite | Result |
|---|---|
| `scripts/security-tests.mjs` | 46/46 |
| `scripts/verify-phase2.mjs` | 25/25 |
| `scripts/sample-questions.mjs` | 29/29 |
| `scripts/persistence-test.mjs` | 6/6 |
| `scripts/contrast-check.mjs` | 26/26 |
| `scripts/e2e-browser.mjs` | 20/20 |

### Remaining security risks

- Patient chat is capability-based (session id + token), not account-based. If both leak (e.g. via
  XSS or a shared device), that conversation is accessible. There is no patient login.
- One staff account seeded from env. No MFA, password reset, roles, or per-staff audit log.
- Login rate limiting is in-memory per instance; a restart resets it and it is not distributed.
- CSRF relies on `SameSite=Strict`, an Origin check in production, and JSON content type — there is
  no separate CSRF token.
- The SQLite file and backups contain patient messages. Encryption at rest and access control depend
  on the host; backups are not separately encrypted.
- `node:sqlite` is still marked experimental in Node 24 (works, prints a warning).
- CSP and Secure cookies are applied only when `NODE_ENV=production`; the local dev `.env` keeps them
  off for HTTP testing.
- No audit trail of who viewed which ticket.

## Live deployment (6 Dec 2026)

- **URL:** https://bright-roots-dental-nu.vercel.app
- **Host:** Vercel (project `bright-roots-dental`)
- **Database:** Neon Postgres free plan via the Vercel Neon integration (`DATABASE_URL`). Local
  development still uses the SQLite file; the DB adapter selects Postgres when `DATABASE_URL` is set.
- **Staff login:** username `staff`; password in the git-ignored `server/.deploy-credentials.txt`.

### Live verification (real requests)

| Check | Result |
|---|---|
| Patient chat, clinic-file answers, Invisalign ticket, pain safety, emergency, discount | 12/12 |
| Staff login, ticket list, staff reply, ticket resolution | 5/5 |
| Live UI at 375: answers shown, clinic-file label, staff dashboard, no sideways scroll | 6/6 |

The first Vercel attempt stored SQLite in Vercel Blob; because Vercel runs multiple function
instances, a reply could be written on one instance and the chat reload could read an older copy,
so answers appeared missing. Neon Postgres provides one shared database and fixed it.

## Claims ledger

- 25/25 API checks pass — `node scripts/verify-phase2.mjs`
- 17/17 real-browser checks pass — `node scripts/e2e-browser.mjs`
- 375px: `{"innerWidth":375,"clientWidth":375,"scrollWidth":375,"inputVisible":true,"buttonVisible":true}`
- 1440px: `{"innerWidth":1440,"clientWidth":1440,"scrollWidth":1440}`
- Health via proxy: `{"ok":true,"service":"dental-clinic-api","messages":51,"tickets":8,"ai":false}`
- Screenshots captured and inspected at 375 and 1440
