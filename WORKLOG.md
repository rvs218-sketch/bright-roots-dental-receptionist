# WORKLOG — Dental Clinic AI Receptionist

## Phase 1 — scaffold and connectivity
- Created `dental-clinic/` (React + Vite + Tailwind client, Express + node:sqlite server) -> `npm install` -> 182 packages, 0 vulnerabilities
- Vite failed: Windows Application Control blocked the rollup native binary -> aliased `rollup` to `@rollup/wasm-node` -> `npm ls rollup` shows `rollup@npm:@rollup/wasm-node@4.70.0`
- Started both servers -> `npm run dev` -> server on 127.0.0.1:4000, Vite on 127.0.0.1:5173
- Health -> `GET /api/health` -> `{"ok":true,...}`; chat POST through Vite proxy returned a reply
- Production build -> `npm run build` -> built successfully

## Phase 2 — clinic file, guardrails, tickets, staff
- Added `server/data/clinic.json` with only verified facts; engine reads it and never invents prices/timings/doctors
- Rule engine answers timings, prices, location; unknown questions create a `needs human` ticket with a 2-working-hour callback line
- Emergency detection -> number 98000 00123 first + `urgent` ticket; medical advice -> no medicine, dentist must see, booking offer; discount/prompt-injection -> polite refusal
- Gemini is optional and only rephrases a file-matched fact; AI output is rejected if it adds numbers/medicine not in the fact
- Added circuit breaker: HTTP 429/401/403 -> 60-minute cooldown, 5xx -> 2-minute, network/timeout -> 30-second; no repeated retries; always falls back to `clinic-file`
- Ticket APIs + `/staff` page: reply inserts a `staff` message into the patient session and sets the ticket to `resolved`; manual status change supported; invalid status rejected with 400

## Mobile overflow fix (375px)
- Diagnosed with headless Edge + CDP device metrics: `Emulation.setDeviceMetricsOverride({width:375,mobile:true})`
- Before fix, Windows headless `--window-size=375` was clipping; with real 375 emulation the layout overflowed because of long header text and non-wrapping tokens
- App header now wraps (`flex-wrap`, smaller padding, truncated title on mobile); main container `w-full max-w-full min-w-0` with `px-3 sm:px-4`; bubbles use `break-words [overflow-wrap:anywhere]`; input `min-w-0 flex-1`; Send button `shrink-0 min-h-[44px]`; global `overflow-x:hidden`
- Staff cards use `min-w-0 max-w-full overflow-hidden`, wrapping buttons, 44px primary tap target
- Measured 375: `scrollWidth 375 == clientWidth 375`, input and Send fully visible; staff 375 same; 1440 `scrollWidth 1440 == clientWidth 1440`

## Connection error fix
- Cause 1: server was started with `node --watch`, which kept restarting (Vite proxy logged `ECONNREFUSED 127.0.0.1:4000`), producing a transient "Could not reach the clinic server"
- Fix: dev script now runs plain `node --env-file-if-exists=.env src/index.js` (no watcher); frontend keeps hot reload via Vite
- Cause 2: `loadMessages` never cleared the error on a later success
- Fix: clear error on success and retry the first fetch once
- Gemini quota/401/403/5xx never surface as a frontend connection error; they return a 200 fallback answer from the clinic file

## Verification (real output)
- `GET http://127.0.0.1:5173/api/health` -> `{"ok":true,"service":"dental-clinic-api","messages":51,"tickets":8,"ai":false}` (DB preserved)
- `node scripts/verify-phase2.mjs` -> **25/25 checks passed**
- `node scripts/e2e-browser.mjs` (real UI typing + clicking Send at 375) -> **17/17 checks passed**
- Screenshots: `C:/Users/Dell/AppData/Local/Temp/kilo/clinic-e2e-375.png`, `clinic-staff-e2e-375.png`, `clinic-e2e-1440.png`

## Deployment readiness
- Express now serves `client/dist` and the API from one process, with SPA fallback for `/staff`; `HOST` defaults to `0.0.0.0`
- `npm run build` -> 44 modules, built in 1.71s
- `npm start` -> `API listening on http://0.0.0.0:4000`
- `GET /` -> HTTP 200, root present, built assets referenced; `GET /staff` -> HTTP 200; same-origin chat POST returned the Saturday answer
- Deployment **BLOCKED**: only Vercel is authenticated and its serverless filesystem cannot persist the SQLite ticket/message data; no Railway/Render/Fly/Turso credentials are present

## Submission checks (6 Dec 2026)
- Loaded the supplied `Frontdesk/clinic-data.json` (Bright Roots Dental) into `server/data/clinic.json`
- Extended engine for doctors, insurance, policies, parking, languages, phone; kept guardrails
- `node scripts/sample-questions.mjs` (reads `Frontdesk/sample-questions.json`) -> **29/29 checks passed**, tickets created: 2
- Added dark-mode styles + `color-scheme`; darkened teal surfaces to `teal-700` for AA
- `node scripts/contrast-check.mjs` -> **26/26** (light+dark, 375 chat + staff; lowest text 4.77:1; `scrollWidth == clientWidth == 375`)
- `node scripts/verify-phase2.mjs` -> **25/25** (staff reply appears in chat, status resolves)
- Health after changes: `{"ok":true,...,"messages":186,"tickets":28,"ai":false}`
- `DATA_DIR` env support added so a host with a persistent disk can keep the SQLite file
- Only remaining submission item: a public link (blocked on host credentials)

## Production security phase (6 Dec 2026)
- Added `server/src/auth.js`: scrypt password hashing/verification, staff sessions (SHA-256 token ids, 8h TTL), seeding from `STAFF_USERNAME` + `STAFF_PASSWORD_HASH` (or local `STAFF_PASSWORD`)
- DB: added `staff`, `staff_sessions`, and `sessions.token_hash` (migration via `PRAGMA table_info`)
- API: login/logout/me; protected tickets, reply and status endpoints with `requireStaff`; `401` without a session
- Patient privacy: random session token per conversation, hashed in DB; messages/chat require the matching token (`403` otherwise)
- Validation: session id/token format, 1–2000 char messages, positive ticket ids, status enum, 16 KB body limit, generic errors
- Hardening: `HttpOnly`/`SameSite=Strict`/`Secure` cookies, login rate limit (10/15m), security headers + production CSP, same-origin checks, no `x-powered-by`
- Health endpoint now checks the DB and leaks no counts/config; `DATA_DIR` controls the SQLite directory
- Added `scripts/backup-db.mjs` (`VACUUM INTO`, keep 7) -> backup created and read back: tickets=37 messages=246
- Added `scripts/security-tests.mjs` (46), `scripts/persistence-test.mjs` (6), `scripts/test-helpers.mjs`, `scripts/hash-password.mjs`
- Updated existing tests for auth + patient tokens: staff 25/25, samples 29/29, contrast 26/26, browser 20/20
- Added `server/.env.example`, `DEPLOYMENT.md`, `render.yaml`; `.gitignore` covers `.env`, `*.db`, `backups/`
- Local `server/.env` generated with a random staff password (git-ignored; not printed)

## Live Vercel deployment (6 Dec 2026)
- Deployed Vercel project right-roots-dental; public URL https://bright-roots-dental-nu.vercel.app
- First attempt used Blob-backed SQLite; Vercel multi-instance cache made staff sessions and tickets unreliable
- Provisioned Neon Postgres (free) via Vercel; app uses DATABASE_URL on Vercel and local SQLite without it
- Live API check -> 17/17 (chat, guardrails, tickets, staff reply)
- Live UI check at 375 -> 6/6 (answers, clinic-file label, staff dashboard, no horizontal overflow)
- Local suites after the DB adapter: security 46, staff 25, samples 29, persistence 6, contrast 26, e2e 20
- Staff login is staff; password is in the git-ignored server/.deploy-credentials.txt (not printed)
