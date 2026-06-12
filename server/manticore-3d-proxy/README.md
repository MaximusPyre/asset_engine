# Manticore 3D proxy

Cloudflare Worker that fronts fal.ai's Hunyuan3D multi-view queue with the
company fal key, so app users get "Manticore Cloud" 3D builds with zero
account setup. The app charges **diamonds** per build (`MESH3D_DIAMOND_COST`
in `src/features/scan3d/mesh3d.ts`), which is the markup: each build costs us
~$0.05 at fal, while 5 💎 is earned through ads/levels or comes out of the
Pro monthly diamond grant.

## Deploy (one-time, ~5 minutes)

1. Get a fal.ai account + key (fal.ai → Dashboard → Keys) and add credit.
2. `cd server/manticore-3d-proxy`
3. `npx wrangler login`
4. `npx wrangler secret put FAL_KEY` → paste the fal key (`id:secret`)
5. `npx wrangler secret put APP_SECRET` → paste a long random string
6. `npx wrangler deploy` → note the workers.dev URL (or attach a custom
   domain, e.g. `3d.manticoretech.com`)

## Wire up the app

In `src/features/scan3d/mesh3d.ts` set:

```ts
export const MANTICORE_3D_ENDPOINT = 'https://manticore-3d-proxy.<acct>.workers.dev'
export const MANTICORE_3D_APP_KEY = '<the APP_SECRET you chose>'
```

Rebuild and ship. "Manticore Cloud" appears as the default, recommended
provider in the 3D setup dialog; fal/Meshy BYO-key options remain for power
users.

## Before scaling

The shared secret only deters casual abuse — it ships inside the APK. Before
promoting this hard, add Play Integrity verification or per-user tokens, and
a Cloudflare rate limit rule on `/api/3d/submit`.
