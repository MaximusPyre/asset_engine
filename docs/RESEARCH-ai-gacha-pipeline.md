# RESEARCH — The AI-Forged Gacha Pipeline

**What it is:** a loot-box system where every pull is a *brand-new, unique 3D
model* generated on demand by a text-to-3D AI (Meshy), instead of drawing
from a finite pre-made asset pool. No two players ever pull the same item.
Built and shipped in Manticore Asset Engine v2.20–2.21 ("Decor Packs").

This doc is the exact technical recipe so it can be replicated in any future
game. Everything below is what actually runs in production.

---

## 1. Why this works (the design insight)

Classic gacha: finite art pool → players hit duplicates → dupes need pity
systems, dust/shard currencies, etc. AI gacha: **the pool is infinite by
construction.** The randomness moves from "which pre-made item did I get"
to "which prompt got composed", and the AI turns that prompt into an asset
nobody has ever seen. The dopamine comes from:

1. Anticipation — generation takes minutes, so the pack "forges" (like an
   egg hatching). Players come back to open it. Retention hook for free.
2. Reveal — card-flip with rarity glow when it's finally ready.
3. True uniqueness — "this exact object exists only in my world."

The cost model also inverts: you pay *per pull generated* (API credits), not
up-front for an art team. Margin control is therefore a *pricing* problem,
not a content problem (§7).

## 2. Architecture overview

```
┌─────────────┐   diamonds   ┌──────────────────┐   API key   ┌─────────┐
│  Client app │ ───────────► │ Cloudflare Worker │ ──────────► │  Meshy  │
│ (React/TS,  │              │   (proxy + rate   │             │ text-to │
│  IndexedDB) │ ◄─────────── │     limiting)     │ ◄────────── │   -3D   │
└─────────────┘   task ids   └──────────────────┘   GLB urls  └─────────┘
```

- The client never sees the Meshy API key. A Cloudflare Worker fronts the
  vendor with our key; the app authenticates to the worker with a shared
  app secret header (`X-MAE-App`) and is charged in soft currency (diamonds)
  *client-side before submission*.
- All state lives client-side (IndexedDB via Dexie). The worker is
  stateless; the client drives the multi-stage generation by polling.

## 3. The roll: composable prompt randomness

A pull = `blueprint × rarity × style`, composed into one prompt string.

**Blueprints** — the "what" (one pool per pack theme):

```ts
interface Blueprint { kind: DecorKind; skinFor?: string; subject: string }
// garden pool: 'potted fern plant', 'stone fountain', 'garden gnome', …
// skins pool:  'wooden door' (skinFor: 'door'), 'armchair' (skinFor: '*'), …
```

**Rarity** — weighted roll, and the weights are public in the UI (60/25/12/3):

```ts
const RARITY_INFO = {
  common:    { weight: 60, color: '#94a3b8' },
  rare:      { weight: 25, color: '#3b82f6' },
  epic:      { weight: 12, color: '#a855f7' },
  legendary: { weight: 3,  color: '#f59e0b' },
}
function rollRarity(): DecorRarity {
  let roll = Math.random() * totalWeight
  for (const [rarity, info] of Object.entries(RARITY_INFO)) {
    roll -= info.weight
    if (roll <= 0) return rarity
  }
}
```

**Style — THE key trick.** Rarity doesn't just change the border color; it
changes the *prompt language*, so higher tiers genuinely look cooler:

```ts
const STYLE: Record<DecorRarity, string[]> = {
  common:    ['simple', 'rustic', 'plain wooden', 'modern minimalist', 'cozy'],
  rare:      ['ornate carved', 'vintage brass', 'painted ceramic', 'art deco'],
  epic:      ['glowing crystal', 'steampunk bronze and gears',
              'ancient overgrown ruins style', 'futuristic neon-accented'],
  legendary: ['majestic golden baroque', 'mythical dragon-themed',
              'celestial starlit enchanted', 'lost-civilization jade and gold'],
}
```

**Final prompt template** (the suffix matters a lot for usable game assets):

```
a {style} {subject}, single standalone object, centered, clean topology, game asset
```

- `single standalone object, centered` → prevents scenes/diorama outputs.
- `clean topology, game asset` → biases toward game-ready meshes.
- Item display name is just `titleCase(style + ' ' + subject)` —
  "Majestic Golden Baroque Door" reads like designed loot, free of charge.

## 4. The two-stage Meshy generation (exact API usage)

Meshy text-to-3D is a two-task pipeline. Verified costs from the dashboard:
**preview = 20 credits, refine = 10 credits → 30 credits per finished model.**

Worker endpoints (Cloudflare Worker, plain `fetch` relays):

```
POST https://api.meshy.ai/openapi/v2/text-to-3d
  headers: Authorization: Bearer <MESHY_KEY>
  body: { mode: 'preview', prompt, art_style: 'realistic', should_remesh: true }
  → { result: '<preview_task_id>' }            [geometry, untextured]

POST https://api.meshy.ai/openapi/v2/text-to-3d
  body: { mode: 'refine', preview_task_id }
  → { result: '<refine_task_id>' }             [PBR textures applied]

GET https://api.meshy.ai/openapi/v2/text-to-3d/<task_id>
  → { status: 'PENDING'|'IN_PROGRESS'|'SUCCEEDED'|'FAILED'|'CANCELED',
      model_urls: { glb: 'https://…' }, task_error?: { message } }
```

Normalize vendor statuses at the proxy so the client only knows
`IN_QUEUE | IN_PROGRESS | COMPLETED | FAILED` — swapping vendors later
becomes a worker-only change.

Timing in practice: preview ≈ 1–3 min, refine ≈ 1–2 min. Total ≈ 5 min per
model — perfect for the "forging" anticipation loop.

## 5. Client-side state machine + background driver

Each pull is a DB row that walks a stage machine:

```
stage: 'preview' ──poll──► (preview SUCCEEDED) ──submit refine──► 'refine'
       'refine'  ──poll──► (refine SUCCEEDED)  ──download GLB───► 'ready'
       any       ──FAILED────────────────────────────────────────► 'failed'
```

```ts
interface DecorItem {
  id: string; name: string; kind: DecorKind; skinFor?: string
  rarity: DecorRarity; prompt: string
  packId: string          // groups pulls into one openable pack
  taskId: string          // current Meshy task being polled
  stage: 'preview' | 'refine' | 'ready' | 'failed'
  revealed?: boolean      // card has been flipped
  model3d?: Blob          // the final GLB, stored locally (IndexedDB)
}
```

The **driver** is a single app-wide React hook (mounted once in the app
shell) that polls every 8s while any row is pending, advances each task one
step, and emits a toast when a model finishes. Key properties:

- Survives navigation: forging continues anywhere in the app.
- Re-entrancy guard (`busyRef`) so a slow tick never overlaps the next.
- Network errors are swallowed → retried next tick (generation is slow
  anyway; aggressive error handling adds nothing).
- The GLB is **downloaded and stored locally immediately** on completion —
  Meshy's asset URLs expire, and local-first means the paid asset can never
  be lost. It's included in user backups (zip with standalone .glb files).

## 6. Purchase flow — charge AFTER submission succeeds

Order of operations in `buyDecorPack` (this ordering prevents both player
grief and free pulls):

1. Check configured + sufficient balance (friendly error otherwise).
2. **Explicit spend confirmation modal** with the exact diamond price.
3. Roll the pack contents locally (`rollPack`).
4. Submit all preview tasks to the worker.
5. **Charge only for what was accepted:** if submission fails midway,
   charge `ceil(cost × submitted / packSize)` — a 3-pack that only got 2
   tasks in charges ⅔. If the *first* submit fails, throw before charging.
6. `bulkAdd` the rows; the background driver takes over from here.
7. Later failures (generation itself) mark the row `failed`; the reveal UI
   shows "(n failed — not charged for quality)". (Optional: auto-refund.)

## 7. Economics (the part that must not be vibes)

Verified numbers (Jun 2026):

| Quantity | Value |
|---|---|
| Meshy cost per model | 30 credits (20 preview + 10 refine) |
| Credit price | $4.00/100 (cheapest tier) → $2.40/100 (4k bulk) |
| **Cost per model (USD)** | **$0.72 – $1.20** |
| Diamond sale price | $2.99/60 … $12.99/400 |
| Net per diamond after Google 15% | $0.0276 (best pack) – $0.0423 |

Pricing rule: **price every SKU so worst-case net revenue (buyer used the
best-value diamond pack) ≥ worst-case cost (cheapest credit tier)**:

| SKU | Price | Worst-case net | Worst-case cost | Margin |
|---|---|---|---|---|
| Single forge | 60 💎 (Pro 55) | $1.66 ($1.52) | $1.20 | +38% (+27%) |
| Triple pack | 150 💎 (Pro 140) | $4.14 ($3.86) | $3.60 | +15% (+7%) |

Margins fatten automatically as volume justifies bulk credits ($2.16/3-pack
cost → triple-pack margin jumps to ~+92%). Generalizable formula:

```
min_price_in_soft_currency = ceil( vendor_cost_worst / (currency_usd_best × (1 − store_cut)) )
```

Guards against abuse/runaway spend (defense in depth):
1. Per-IP daily caps in the worker (KV-backed, fails open).
2. Hard monthly spend limit in the vendor dashboard (the real backstop).
3. Soft currency only enters via IAP/ads/subscription — never earnable in
  unbounded gameplay loops.

## 8. The reveal UX (where the dopamine is cashed)

- Unopened pack = a pulsing gradient card ("⚒️ Forging your decor… 2/3")
  that becomes "🎁 Pack ready — tap to open!" Pack can't open until all
  models finished — anticipation is the feature, not a loading bug.
- Reveal screen: full-screen dark backdrop, one card per pull, CSS 3D flip
  on tap (`perspective` + `rotateY(180deg)` + `backface-visibility`), and
  the flipped face has `box-shadow: 0 0 32px <rarityGlow>`.
- The card front embeds a **live 3D viewer** (`<model-viewer>` with
  auto-rotate) — the player's first sight of their unique item is it
  spinning. This beats any static thumbnail.
- `revealed` is persisted per card, so a half-opened pack resumes.

## 9. Making pulls matter (sinks for the assets)

Pulled assets must have somewhere to live or the loop dies:

1. **World placement** — plants/exterior pieces are placeable on the
   player's island (tap-to-place via raycast on a ground plane). Each piece
   is ONE object: placing is exclusive, picking it up returns it to the
   collection (enforced via a `placedDecorIds` set checked at placement).
   Placed pieces support resize (scale multiplier persisted per placement)
   and removal via a tap-chip editor.
2. **Skins** — pulls tagged `skinFor` ('door', 'window', '*' for any
   furniture) can replace the rendered model of an existing world object
   (`fixture.skinDecorId` → render decor GLB instead of the default mesh).
   "Pull a legendary door → apply it to YOUR door" is a strong hook.

## 10. Replication checklist for a new game

1. Vendor proxy: stateless worker holding the API key; shared-secret header;
   normalized statuses; per-IP rate caps; vendor dashboard spend limit.
2. Prompt system: blueprint pools (the "what") × rarity-tiered style
   adjectives (the "how cool") × a fixed asset-quality suffix.
3. Public weighted rarity roll; rarity drives prompt language AND UI glow.
4. Pull rows in local DB with a stage machine; one global polling driver;
   download + store the final asset locally the moment it's ready.
5. Confirm-spend → submit → charge-for-accepted ordering.
6. Price from the formula in §7 against *worst-case* cost and *worst-case*
   net per currency unit. Re-verify vendor credit costs from the dashboard,
   not the marketing page.
7. Forge-wait → pulsing ready card → flip reveal with live 3D viewer.
8. Give every pull a home: placement system + skin system minimum.
9. Label clearly if the game also tracks real things: "digital only".
10. Include the paid assets in user backups/exports — they paid for them.

## 11. Pitfalls hit during the build (so you don't)

- **Meshy asset URLs expire.** Download the GLB server-side or client-side
  immediately; never store the URL as the source of truth.
- **Preview vs refine are separate billable tasks.** Budget 30 credits/model,
  not 20. The refine submit takes `preview_task_id`, not the prompt.
- **`should_remesh: true`** gives cleaner low-poly topology for real-time use.
- A 3-pack = 3 parallel preview tasks → may trip vendor concurrency limits
  at scale; queue submits if you sell 10-packs.
- Charge *after* submission acceptance but *before* generation completes;
  refund-on-quality-failure proportionally. Never charge on confirm alone.
- Keep the vendor swap point at the proxy: the client speaks only your
  normalized API, so Meshy → (next year's better model) is a worker change.
