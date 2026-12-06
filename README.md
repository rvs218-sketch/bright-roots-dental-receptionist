# Bright Roots Dental â€” AI Receptionist

Patient chat at `/`, protected staff dashboard at `/staff`. Answers come only from the clinic file
(`server/data/clinic.json`); unknown questions become tickets. Works with no AI key.

## Stack

- Client: React 19, Vite 6, Tailwind CSS 4, React Router 7
- Server: Node.js + Express 4, SQLite locally (`node:sqlite`) and Postgres (Neon) on Vercel
- Workspaces: one install covers `client/` and `server/`

## Setup

```
npm install
```

Create the local environment file (never committed):

```
cp server/.env.example server/.env
```

Set at least:

```
STAFF_USERNAME=staff
STAFF_PASSWORD_HASH=scrypt$...   # generate with: node scripts/hash-password.mjs "your-password"
COOKIE_SECURE=false              # local HTTP only
```

For local development you may use `STAFF_PASSWORD` instead; the server hashes it at startup and the
database stores only the hash.

## Run

Development (Vite + Express):

```
npm run dev
```

Production-style (one service, Express serves the built client):

```
npm run build
npm start
```

- Patient chat: http://127.0.0.1:4000/
- Staff login: http://127.0.0.1:4000/staff

Stop with `Ctrl+C`.

## Staff access

- `/staff` shows a login form. The API behind it (`/api/tickets`, staff replies, status changes) is
  protected server-side and returns `401` without a valid session.
- Passwords are stored as `scrypt` hashes, never plain text.
- Sessions use an opaque random token in an `HttpOnly`, `SameSite=Strict` cookie (and `Secure` in
  production). Log out at the top of the dashboard.
- After too many failed logins, the API returns `429` for 15 minutes.

## Patient privacy

- Each conversation has a random id plus a separate random token. The token is stored in the browser
  and hashed in the database. A session id alone cannot read a conversation.
- All API inputs are validated (session id, token, message length, ticket id, status).
- API keys and database paths stay server-side.

## Tests

Start the server first (`npm start`), then:

```
npm run test:security     # auth, isolation, validation, business rules
npm run test:staff        # tickets, staff reply, status changes
npm run test:samples      # the 8 sample questions
npm run test:persistence  # SQLite survives a server restart (temp DATA_DIR)
npm run test:contrast     # 375px layout + light/dark contrast (headless Edge)
npm run test:browser      # real UI end-to-end (headless Edge)
node scripts/live-check.mjs      # live API (set BASE_URL + ENV_FILE)
node scripts/live-ui-check.mjs   # live UI at 375px (headless Edge)
```

The sample test reads `Desktop/Frontdesk/sample-questions.json`; override with `SAMPLE_PATH`.

## Backup

```
npm run backup
```

Writes a timestamped copy to `backups/` using `VACUUM INTO`, keeping the last 7. `backups/` and
database files are git-ignored.

## Deploy

Current production: **Vercel + Neon Postgres** — https://bright-roots-dental-nu.vercel.app

See `DEPLOYMENT.md`. Local development uses a SQLite file; on Vercel the app uses the
`DATABASE_URL` provided by Neon. A Render persistent-disk option is also documented.

## Notes

- Vite's Rollup native binary is blocked on this machine, so `rollup` is aliased to
  `@rollup/wasm-node` in the root `package.json` overrides. Keep it.
- `node:sqlite` prints an experimental warning on Node 24; this is expected.
