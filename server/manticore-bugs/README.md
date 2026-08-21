# Manticore Bugs

Cloudflare Worker that collects in-app bug reports (optional photos and short videos in R2) and exposes an agent API for Cursor Automations to claim, fix, and resolve tickets.

Create payload: `screenshotDataUrl` (legacy first image) and/or `attachments: [{ dataUrl, fileName?, kind? }]`.
Agent can `GET /api/tickets/:id/attachments` and `GET /api/tickets/:id/attachments/:n`.

## Setup

```bash
cd server/manticore-bugs
npm install
npx wrangler d1 create manticore-bugs
# paste database_id into wrangler.toml
npx wrangler r2 bucket create manticore-bug-screenshots
npx wrangler d1 execute manticore-bugs --remote --file=schema.sql
npx wrangler secret put APP_KEY        # paste a long random string; match VITE_BUGS_APP_KEY
npx wrangler secret put AGENT_SECRET   # for Cursor automation Bearer token
npm run deploy
```

Set in the app (`.env` / build env):

- `VITE_BUGS_ENDPOINT=https://manticore-bugs.<account>.workers.dev`
- `VITE_BUGS_APP_KEY=<same as APP_KEY secret>`

Optional: after creating a Cursor Automation with a **webhook** trigger, put its URL in wrangler:

```bash
npx wrangler secret put CURSOR_WEBHOOK_URL
# or [vars] CURSOR_WEBHOOK_URL = "https://..."
```

## Rolling updates (honest scope)

| Layer | What happens today |
|-------|--------------------|
| Ticket → fix | Cursor agent claims open tickets, patches code, opens a PR, marks ticket `fixed` with `prUrl` |
| Ship to phone | You (or CI) merge + `npm run android:install` / Play release |
| Silent web OTA | Not included yet — add Capgo Live Update later if you want UI fixes without APK reinstall |

## Cursor Automation (suggested)

**Trigger:** schedule every 30–60 minutes *or* webhook on `ticket.created`  
**Tools:** repo checkout, shell, PR create  
**Instructions (summary):**

1. `GET /api/tickets?status=open` with `Authorization: Bearer $AGENT_SECRET`
2. Claim the oldest ticket
3. Download screenshot if present (`GET .../screenshot`); extra files via `GET .../attachments`
4. Reproduce from title/body/route/appVersion
5. Fix in this repo; bump patch version + changelog
6. Open a PR; `POST .../resolve` with `{ status: "fixed", prUrl, notes }`
7. Do not auto-push to production devices — leave install/release to humans/CI

See `ops/bugs/CURSOR-AUTOMATION.md` for the full prompt draft.
