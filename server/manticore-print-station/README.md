# Manticore Print Station — Cloudflare Worker

Pro users publish container label manifests from the app and print on a **PC browser**
to a wired thermal printer. No DroidPrint / CUPS Link on Android.

## Deploy

```bash
cd server/manticore-print-station
npx wrangler kv namespace create PACKS
# paste id into wrangler.toml [[kv_namespaces]] id = "..."

npx wrangler secret put APP_SECRET   # long random string (same pattern as tours)
npx wrangler deploy
```

Paste into `src/features/printStation/cloud.ts`:

```ts
export const PRINT_STATION_ENDPOINT = 'https://manticore-print-station.<acct>.workers.dev'
export const PRINT_STATION_APP_KEY = '<APP_SECRET>'
```

## Endpoints

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| POST | `/api/print-packs` | X-MAE-App | App publishes label pack → `{ code }` |
| GET | `/api/print-packs/:code` | none (code is secret) | PC fetches pack |
| GET | `/` | none | Print station web UI |

Packs expire after **24 hours**. Max **500 labels** per pack.

## User flow

1. **Phone (Pro):** Settings or container → **Send labels to PC** → pick containers → get 6-char code
2. **PC:** Open `https://…workers.dev/?code=PL8K2M` → select labels → **Print** → pick Rollo in browser dialog

Also available in-app at `#/print-station` (same API).
