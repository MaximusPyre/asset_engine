# Cursor Automation — Manticore bug tickets → fix → OTA

Preferred path: **webhook on every new ticket** (instant). Optional hourly cron as a safety net for anything the webhook missed.

## Pipeline

```
Phone Report a bug
  → manticore-bugs Worker (D1 + screenshot R2)
  → POST CURSOR_WEBHOOK_URL  (ticket.created)
  → Cursor Automation (cloud agent)
  → claim → merge-open-bug-prs.sh → fix → bump patch → npm run ota:publish
  → phones auto-apply (Capgo autoUpdate: always)
```

**Capgo replaces the entire web bundle.** Publishing from `master` without unmerged `fix(bugs)` PRs wipes earlier OTA-only fixes (receipt Add photo, photo editor, multi-screenshot tickets). Always run `bash scripts/merge-open-bug-prs.sh` before changing code. `npm run ota:publish` runs that merge plus `scripts/check-ota-regressions.sh` and will refuse to ship if those fixes are missing.

Native/plugin/Gradle changes cannot OTA — agent must say so and skip `ota:publish` / request an APK install.

## Secrets (Cloud Agent / automation env)

| Name | Value |
|------|--------|
| `BUGS_ENDPOINT` | `https://manticore-bugs.manticoreassetengine.workers.dev` |
| `AGENT_SECRET` | `~/.config/manticore/bugs-agent-secret.txt` |
| `OTA_PUBLISH_SECRET` | `~/.config/manticore/ota-publish-secret.txt` |
| `OTA_ENDPOINT` | `https://manticore-ota.manticoreassetengine.workers.dev` |

After saving the webhook automation, copy its URL into the bugs worker (already done if URL matches):

```bash
cd server/manticore-bugs
npx wrangler secret put CURSOR_WEBHOOK_URL
# paste: https://api2.cursor.sh/automations/webhook/<id>

npx wrangler secret put CURSOR_WEBHOOK_AUTH
# paste the value from Automations → "Copy auth header" (Bearer token)
```

Direction of the webhook:

```
Phone → manticore-bugs → POSTs TO Cursor's webhook URL  →  automation runs
         (not the other way around)
```

## Prompt

```
You fix Manticore Asset Engine bugs from the ticket API, then ship web fixes via OTA.

Webhook runs may include a JSON body with event ticket.created and ticket.id — prefer that ticket.
Otherwise: GET $BUGS_ENDPOINT/api/tickets?status=open with Authorization: Bearer $AGENT_SECRET

0. bash scripts/merge-open-bug-prs.sh — fold unmerged fix(bugs) PRs into this branch first (Capgo OTA replaces the whole bundle)
1. Claim: POST .../tickets/<id>/claim { "agent": "cursor-automation" }
2. GET ticket + screenshot if hasScreenshot; extra files via GET .../attachments and .../attachments/:n
3. Fix the bug (keep surface.ts archive gates; do not delete archived features). Do not reintroduce `!item && photos.length === 0` on the item-editor Add photo CTA.
4. Bump patch in package.json + Settings/BugReport APP_VERSION + changelogs/vX.Y.Z.md
   Only bump android versionCode/Name if the fix needs a native APK
5. Run tsc / npm run build
6. If web-only: export OTA_PUBLISH_SECRET and run npm run ota:publish (required — do not skip)
7. Open a PR: fix(bugs): <title> (<id>) — note whether OTA was published
8. POST .../resolve { "status":"fixed", "prUrl", "notes" } — include OTA version if published
9. One ticket per run. No force-push. No committing secrets.
```

## Why some things still need an APK

Capgo OTA replaces the **web bundle** only. New Capacitor plugins, Android Java, Gradle, or permissions still need `npm run android:install` / Play — that is a platform limit, not a missing feature.
