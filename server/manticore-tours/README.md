# Manticore Tours

Cloudflare Worker + KV behind "visit codes": publish a walkable home tour,
get a 6-character code (`HX7K2P`), anyone with the app enters it and strolls
your place in first person. MMO Phase 1.

Tours are privacy-safe by construction — the app exports geometry, floor
styles, and furniture (with scanned meshes), never items, containers,
values, photos, or anchors.

## Deploy (one-time, ~5 minutes)

1. `cd server/manticore-tours`
2. `npx wrangler login`
3. `npx wrangler kv namespace create TOURS` → paste the id into `wrangler.toml`
4. `npx wrangler secret put APP_SECRET` → a long random string
5. `npx wrangler deploy` → note the workers.dev URL

## Wire up the app

In `src/features/tours/cloud.ts` set:

```ts
export const TOURS_ENDPOINT = 'https://manticore-tours.<acct>.workers.dev'
export const TOURS_APP_KEY = '<the APP_SECRET you chose>'
```

Rebuild and ship. The Visit page's code entry lights up automatically, and
"Share walkable tour" gains a "Publish for a visit code" option.

## Costs & limits

- KV free tier: 100k reads/day, 1k writes/day, 1 GB — plenty for launch.
- Tours expire after 180 days; size-capped at 20 MB (large scanned meshes
  can push a building tour over — those travel as files instead).

## MMO Phase 2 ideas

Live presence (Durable Objects + WebSockets), avatars, guest books on
shelves, public showcase galleries, "most visited homes" leaderboard.
Needs accounts + moderation — build when tours get traction.
