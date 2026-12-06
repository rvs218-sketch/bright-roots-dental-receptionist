# Deployment

## Current deployment — Vercel + Neon Postgres

- **Live URL:** https://bright-roots-dental-nu.vercel.app
- **Vercel project:** `bright-roots-dental` (team `vijaya19`)
- **Repository:** https://github.com/rvs218-sketch/bright-roots-dental-receptionist
- **Database:** Neon Postgres (free plan), connected through the Vercel Neon integration.
  `DATABASE_URL` is set by Vercel. The app uses Postgres when `DATABASE_URL` exists and SQLite
  locally when it does not.
- **Staff login:** username `staff`; the password is in the local, git-ignored
  `server/.deploy-credentials.txt` (not in this document or the repository).

### Vercel environment variables

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `COOKIE_SECURE` | `true` |
| `TRUST_PROXY` | `true` |
| `NODE_VERSION` | `24` |
| `STAFF_USERNAME` | `staff` |
| `STAFF_PASSWORD_HASH` | `scrypt$...` (secret) |
| `SESSION_TTL_HOURS` | `8` |
| `DATABASE_URL` | set by the Neon integration |
| `GEMINI_API_KEY` | optional; leave unset to always use the clinic file |

The private Blob store created during an earlier experiment is unused; it can be deleted from
the Vercel dashboard.

### Deploying an update

```
git push                 # Git integration deploys, or:
npx vercel --prod --yes
```

### Backups (Neon)

Use the Neon dashboard (branch/backup or SQL editor) or `pg_dump` with `DATABASE_URL`. The
`npm run backup` script is for the local SQLite file only.

### Verify

```
BASE_URL=https://bright-roots-dental-nu.vercel.app ENV_FILE=server/.deploy-credentials.txt node scripts/live-check.mjs
```

---

## Alternative — Render with a persistent disk (SQLite)

The app also runs as a single Node service with a SQLite file on a persistent disk. Do not use a
serverless filesystem for that version; tickets would reset.

1. Put this folder in a Git repository (root, or set Render's Root Directory to `dental-clinic`).
2. Generate a staff hash: `node scripts/hash-password.mjs "your-strong-password"`.
3. Render → New → Web Service → Node.
   - Build: `npm install && npm run build`
   - Start: `npm start`
   - Health check: `/api/health`
   - Instance type that supports persistent disks (Render's free plan does not).
4. Add a disk at `/var/data` (1 GB) and set `DATA_DIR=/var/data`.
5. Environment: `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=10000`, `TRUST_PROXY=true`,
   `COOKIE_SECURE=true`, `STAFF_USERNAME`, `STAFF_PASSWORD_HASH`, `SESSION_TTL_HOURS=8`.
   Leave `DATABASE_URL` unset so the app uses SQLite on the disk. Do **not** set `BLOB_STORE_ID`.
6. `render.yaml` is included as a Blueprint (adjust plan/region).
7. Backups: `npm run backup` writes to `$DATA_DIR/backups` (persistent), keeping 7. Restore by
   stopping the service, replacing `/var/data/clinic.db`, and starting it again.

## Security notes

- Staff APIs require a server-side session; hiding `/staff` is not the protection.
- Patient chats use a per-conversation random token, hashed in the database.
- Cookies are `HttpOnly`, `SameSite=Strict`, and `Secure` in production.
- The database contains patient messages. Protect the Neon credentials and the local
  `.env.local` / `server/.env`; never commit them.
