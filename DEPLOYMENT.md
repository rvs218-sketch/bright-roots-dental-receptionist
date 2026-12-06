# Deployment — Render with a persistent disk

The app runs as **one Node service**: Express serves the API and the built React app, and stores
data in a SQLite file. That file must live on a persistent disk. Do **not** deploy this to a
serverless host (Vercel, Netlify Functions) — their filesystems are ephemeral and tickets would
disappear between requests.

## What you need

- A Git repository containing this `dental-clinic` folder (use it as the repo root, or set Render's
  **Root Directory** to `dental-clinic`).
- A Render account with a plan that supports persistent disks. Render's free plan does not support
  disks; use a paid instance type (check Render's current pricing before you start).

## 1. Generate the staff password hash

Never put a plain password in a committed file. From this folder:

```
node scripts/hash-password.mjs "choose-a-strong-password"
```

Copy the printed `scrypt$...` value. You will paste it as `STAFF_PASSWORD_HASH`.

## 2. Create the Render Web Service

1. New → **Web Service** → connect the repository.
2. Runtime: **Node**.
3. Build Command: `npm install && npm run build`
4. Start Command: `npm start`
5. Health Check Path: `/api/health`
6. Instance type: one that supports disks.

## 3. Add the persistent disk

In the service's **Disks** tab:

- Name: `clinic-data`
- Mount Path: `/var/data`
- Size: 1 GB (enough for this app)

The app writes `clinic.db` into `DATA_DIR`. Set `DATA_DIR=/var/data` so it lands on the disk.

You can also use the included `render.yaml` as a Blueprint (adjust the plan and region).

## 4. Environment variables

Set these in Render → Environment. Never commit them.

| Variable | Value | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Enables CSP, Secure cookies, proxy trust |
| `HOST` | `0.0.0.0` | Render needs this |
| `PORT` | `10000` | Render provides `PORT`; keep the app on it |
| `TRUST_PROXY` | `true` | Correct client IPs behind Render's proxy |
| `COOKIE_SECURE` | `true` | HTTPS only |
| `DATA_DIR` | `/var/data` | Must match the disk mount |
| `STAFF_USERNAME` | e.g. `staff` | Your choice |
| `STAFF_PASSWORD_HASH` | `scrypt$...` | From step 1 |
| `SESSION_TTL_HOURS` | `8` | Staff session lifetime |
| `GEMINI_API_KEY` | optional | Leave unset to always use the clinic file |

`APP_ORIGIN` is optional; set it to the public URL (e.g. `https://your-app.onrender.com`) if you
want an extra origin check. The backend already enforces same-origin in production.

## 5. First run and checks

After the deploy finishes:

1. Open `https://<your-app>.onrender.com/api/health` → `{"ok":true,...}`.
2. Open `/` → patient chat works with no login.
3. Open `/staff` → login form. Sign in with `STAFF_USERNAME` and the password you hashed.
4. Ask an unknown question in patient chat, then refresh `/staff` → the ticket is there.
5. Reply from `/staff`, then refresh the patient chat → the reply appears.

## 6. Backups

The disk is persistent, but take backups anyway.

On the Render instance (Shell tab), from this folder with `DATA_DIR` set:

```
npm run backup
```

This uses SQLite `VACUUM INTO` to write `$DATA_DIR/backups/clinic-<timestamp>.db` (for example
`/var/data/backups/...`, which is on the persistent disk) and keeps the last 7.
Download the file from the disk, or copy it off the instance.

Restore:

1. Stop the service.
2. Replace `/var/data/clinic.db` with the backup file (keep the name `clinic.db`).
3. Start the service and check `/api/health` and `/staff`.

Because `backups/` and `*.db` are git-ignored, they never reach the repository.

## 7. Updating staff credentials

Change `STAFF_PASSWORD_HASH` in Render and redeploy. The server updates the staff row on startup.
Existing staff sessions remain valid until they expire (`SESSION_TTL_HOURS`); use **Log out** or
restart the service to clear them immediately.

## Security notes for this deployment

- Staff APIs require a valid server-side session. Hiding `/staff` in the browser is not the
  protection; the API returns `401` without a session.
- Patient chats are protected by a per-conversation random token stored in the browser and hashed in
  the database. A session id alone cannot read a conversation.
- Cookies are `HttpOnly`, `SameSite=Strict`, and `Secure` in production.
- The SQLite file contains patient messages. Protect the disk and backups like any other patient
  record; use the host's disk encryption and access controls.
