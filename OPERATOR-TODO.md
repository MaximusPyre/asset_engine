# OPERATOR-TODO — everything only YOU can do before shipping

The code is ready. These are the credential, console, and store steps that
require your accounts. Work top to bottom; each section says exactly what to
do and where the result gets pasted.

---

## 1. Cloudflare — Manticore AI proxy (3D builds + appraisals)

One worker powers BOTH paid AI features. Users pay diamonds; you pay cents.

1. Accounts:
  - fal.ai → create account → Billing → add ~$10 credit → Dashboard → Keys →
   create a key. Copy the WHOLE `id:secret` string.
  - platform.openai.com → create account → add ~$5 credit → API keys →
  create key (`sk-…`).
  ⚠️ STATUS 2026-06-12: the deployed OPENAI_KEY returns "exceeded your
  current quota" — the OpenAI account has NO CREDIT. Add ~$5 at
  platform.openai.com → Billing, or the AI Appraiser AND the new AI
  receipt import will fail (diamonds auto-refund on failure, so users
  aren't charged — but the features won't work).
2. Deploy:
  ```bash
   cd server/manticore-3d-proxy
   npx wrangler login
   npx wrangler secret put FAL_KEY      # paste the fal id:secret
   npx wrangler secret put OPENAI_KEY   # paste the sk-… key
   npx wrangler secret put APP_SECRET   # invent a LONG random string, save it
   npx wrangler deploy                  # note the https://….workers.dev URL
  ```
3. Paste into the app — `src/features/scan3d/mesh3d.ts`:
  ```ts
   export const MANTICORE_3D_ENDPOINT = 'https://manticore-3d-proxy.<acct>.workers.dev'
   export const MANTICORE_3D_APP_KEY = '<the APP_SECRET>'
  ```
   This single edit turns on: Manticore Cloud as the default 3D provider AND
   diamond-charged AI appraisals. (The appraiser shares the endpoint.)

4. **NEW in v2.20.0 — Meshy key (3D engine choice + Decor Packs):**
  ```bash
   cd server/manticore-3d-proxy
   npx wrangler secret put MESHY_KEY    # paste your msy_… key
   npx wrangler deploy
  ```
  - Get the key at meshy.ai → Settings → API Keys (needs a paid Meshy API
    plan; the $20/mo tier includes 1,000 credits).
  - REAL economics (verified on your dashboard Jun 2026 — one model =
    20-credit preview + 10-credit refine = **30 credits = $0.72–1.20**
    depending on credit tier; $2.40/100 when bought 4,000 at a time):
    - "Meshy" engine on 3D scans: charged **45 💎 (40 Pro)** — nets
      ≥ $1.24 after Google's 15% even at the worst diamond rate. (fal
      engine stays 12 💎 / 8 💎 — fal only costs us ~$0.05–0.10/build.)
    - 🎴 Decor Packs: **single pull 60 💎 (55 Pro)**, **3-pack 150 💎
      (140 Pro)** — both clear worst-case cost at every diamond pack rate.
  - Buy credits in bulk (4,000 for ~$96) once volume picks up — that
    nearly doubles the decor pack margin.
  - Until the secret is set, Meshy features return a clean "not
    configured" message; the fal.ai engine keeps working regardless. Set a
    spend cap in the Meshy dashboard like you did for fal/OpenAI.

## 2. Cloudflare — Manticore Tours (visit codes)

```bash
cd server/manticore-tours
npx wrangler kv namespace create TOURS   # paste the id into wrangler.toml
npx wrangler secret put APP_SECRET       # another long random string
npx wrangler deploy
```

Paste into `src/features/tours/cloud.ts`:

```ts
export const TOURS_ENDPOINT = 'https://manticore-tours.<acct>.workers.dev'
export const TOURS_APP_KEY = '<that APP_SECRET>'
```

## 2b. Cloudflare — Print Station (PC label printing)

Pro users get a 6-char code on the phone; open the worker URL on a PC and print
to a wired thermal printer (no DroidPrint).

```bash
cd server/manticore-print-station
npm install              # local wrangler — avoids npx ENOTEMPTY errors
npm run kv:create        # first time only; if "already exists":
                         #   npx wrangler kv namespace list  → paste PACKS id into wrangler.toml
npx wrangler secret put APP_SECRET
npm run deploy
```

Paste into `src/features/printStation/cloud.ts`:

```ts
export const PRINT_STATION_ENDPOINT = 'https://manticore-print-station.<acct>.workers.dev'
export const PRINT_STATION_APP_KEY = '<that APP_SECRET>'
```

Then rebuild/install the app. PC print URL: `https://…workers.dev/?code=XXXXXX`

## 2c. Cloudflare — Manticore Accounts (Google sign-in + sync)

PC companion and cross-device sync. Users sign in with Google; inventory zip + 💎
balance live on your worker (D1 + R2). **New accounts start with 0 diamonds** —
no free ad grants.

### Google Cloud Console

1. [console.cloud.google.com](https://console.cloud.google.com) → **APIs & Services → OAuth consent screen**
   - User type: **External** (or Internal if Workspace-only)
   - Fill app name, support email, developer contact
   - Scopes: only `openid`, `email`, `profile` (non-sensitive)
   - If status is **Testing**, add your Gmail under **Test users**
2. **Credentials** → **OAuth 2.0 Client ID** → type **Web application**
3. **Authorized redirect URIs** (required for Android sign-in):
   - `https://manticore-accounts.manticoreassetengine.workers.dev/api/auth/google/callback`
4. Optional **Authorized JavaScript origins** (PC in-app button only):
   - `http://localhost:5173`
   - `https://YOUR_PC_DOMAIN`
5. Copy **Client ID** and **Client secret** (`….apps.googleusercontent.com`)

### Deploy the accounts worker

```bash
cd server/manticore-accounts
npx wrangler d1 create manticore-accounts
# paste database_id into wrangler.toml
npx wrangler d1 execute manticore-accounts --remote --file=schema.sql
npx wrangler r2 bucket create manticore-account-sync
npx wrangler secret put SESSION_SECRET    # long random string
npx wrangler secret put GOOGLE_CLIENT_ID  # Web client id from Console
npx wrangler secret put GOOGLE_CLIENT_SECRET  # Web client secret from Console
# also set GOOGLE_CLIENT_ID in wrangler.toml [vars] for the sign-in page
npx wrangler deploy
```

### Paste into the app

Create `.env.local` (gitignored) or rely on the live defaults in `src/features/account/config.ts`:

```bash
VITE_GOOGLE_CLIENT_ID=151443637859-epjfcn09ivoqosskeseq0g8rijs9ihso.apps.googleusercontent.com
VITE_ACCOUNTS_ENDPOINT=https://manticore-accounts.manticoreassetengine.workers.dev
```

Or edit `src/features/account/config.ts` defaults directly for production builds.

Rebuild Android after changing env vars. Users open **Settings → Cloud backup (Google)**
on phone or PC. On Android, tap **Sign in with Google** — it opens Chrome with the
account picker, then returns to the app. On PC/web, use the embedded Google button.
Tap **Sync now** after sign-in — same vault everywhere.

## 3. Release signing (required before Play upload)

The release build currently falls back to debug signing because
`android/keystore.properties` doesn't exist.

```bash
cd android
keytool -genkeypair -v -keystore manticore-upload.keystore \
  -alias manticore -keyalg RSA -keysize 2048 -validity 10000
```

Create `android/keystore.properties` (NEVER commit it — it's gitignored):

```properties
storeFile=manticore-upload.keystore
storePassword=<password>
keyAlias=manticore
keyPassword=<password>
```

⚠️ Your phone currently has the debug-signed build. The first Play-signed
install will require an uninstall → use Settings → Backup first so you can
restore your data.

## 4. Google Play Console (~$25 one-time dev fee)

### App setup

- Create app: "Manticore Asset Engine", package `com.manticore.assetengine`.
- Enroll in Play App Signing (default) and upload
`android/app/build/outputs/bundle/release/app-release.aab`
to **Internal testing** first.

### In-app products — Monetize → Products

Create these EXACT ids (the app registers them by id):


| Type                          | Product id                                                                | Suggested price      |
| ----------------------------- | ------------------------------------------------------------------------- | -------------------- |
| Subscription                  | `manticore_asset_engine` (base plan `manticore-asset-engine-pro-monthly`) | $4.99/month — ✅ DONE |
| One-time product (consumable) | `60_diamonds`                                                             | $2.99 — ✅ DONE       |
| One-time product (consumable) | `150_diamonds`                                                            | $5.99 — ✅ DONE       |
| One-time product (consumable) | `400_diamonds`                                                            | $12.99 — ✅ DONE      |


All three diamond products are live in Play Console with a single Buy
purchase option each (backwards compatible) — the app code registers
these exact ids. The old `manticore_asset_engine_diamonds` multi-option
product should stay DEACTIVATED. (The legacy `pro_unlock` one-time
product was removed from the app — we're not live yet, so there are no
grandfathered owners to honor.)

Add yourself under Settings → License testing to test purchases without
being charged.

### Unit economics (why these prices are profitable)

- Diamonds sell at $0.032–0.050 each depending on pack.
- 3D build: charges 12 💎 (8 💎 Pro) ≈ $0.38–0.60 ($0.26–0.40 Pro) revenue
vs ~$0.05–0.10 fal.ai cost → profitable on every request.
- Appraisal: 1 💎 per 20 items (40 Pro) vs <$0.01 OpenAI cost → ~pure margin.
- Pro $4.99/mo grants 60 💎 (~$2–3 retail) + discounts → strong upsell that
still nets ahead, and subscribers buy extra packs.

### AdMob (real ads)

1. admob.google.com → create app → copy the **App ID** (`ca-app-pub-…~…`).
2. Replace the test App ID in
  `android/app/src/main/AndroidManifest.xml`
   (`com.google.android.gms.ads.APPLICATION_ID`).
3. Create one **Banner** and one **Rewarded** ad unit; paste their ids in
  `src/features/ads/ads.ts` (`AD_BANNER_UNIT_ID`, `AD_REWARDED_UNIT_ID`)
   and set `AD_IS_TESTING = false`.
4. Link AdMob ↔ Play Console.
5. **app-ads.txt** (✅ code done — one deploy + one Play field left):
  "Site domain" = the website listed on your Play Store listing (Store
   settings → Store listing contact details → Website), NOT something
   Google hosts for you. Ad-spend crawlers fetch
   `https://<that domain>/app-ads.txt` to verify you authorized AdMob to
   sell your ad space. No website? No problem — the tours worker now
   serves it. Do:
  - `cd server/manticore-tours && npx wrangler deploy`
  - In Play Console, set the app's **Website** field to your tours
  worker URL (e.g. `https://manticore-tours.<you>.workers.dev`).
  - After the app is live, AdMob → app → app-ads.txt → "Check for
  updates" (crawls take up to 24h).
   Note: ads serve fine WITHOUT app-ads.txt — it only unlocks some
   premium advertiser spend. Not a launch blocker.

### Policy declarations (Play will ask — have answers ready)

- **Background location** (geofencing arrival alerts): App content →
Sensitive permissions → declare `ACCESS_BACKGROUND_LOCATION`; you must
upload a short screen-recording showing Settings → Arrival detection and
the permission prompt flow. Copy: "Manticore Asset Engine uses background
location to detect arrival at the user's saved storage locations and
remind them to log container transfers. Feature is opt-in."
- **Data safety form**: all inventory data stored on-device; photos/orbit
captures sent transiently to fal.ai / OpenAI for processing when the user
triggers AI features; no ads-independent personal data sale.
- **Privacy policy URL**: required. Host one (state: local-only storage,
optional AI uploads, AdMob advertising).
- **Content rating** questionnaire + target audience (18+ recommended —
simplest with ads).

## 5. Rebuild + ship after pasting credentials

```bash
npm run build && npx cap sync android
cd android && ./gradlew bundleRelease
# upload app/build/outputs/bundle/release/app-release.aab to Play Console
```

## 6. Pre-flight test list (license-tester account, real device)

- [x] Buy `diamonds_60` → wallet +60 💎, loot toast fires.
- [x] Subscribe `manticore_asset_engine` monthly plan → Pro features unlock, monthly 💎 grant lands.
- [x] 3D scan a container → "Build now · 12 💎" (8 💎 once subscribed) → model arrives.
- [x] AI Appraiser run → diamonds deducted, values land, refund on airplane-mode failure.
- [x] Coin Store → Watch ad → +1 💎 (button shows the remaining daily allowance).
- [x] Inventory report / backup export → file lands in Documents/Manticore AND share sheet opens.
- [x] Share a tour file + (after worker deploy) publish/visit by code.
- [x] Background location: full opt-in flow, then arrival notification with app killed.

## eBay Sell API (v2.23.0 — Sign in with eBay)

Mercari has no US seller API. We use **eBay OAuth** + Sell Inventory API so each user
connects their own eBay account in Settings.

### Where RuName comes from (you don’t “find” it — eBay creates it)

On developer.ebay.com → your app → **User Tokens** (the page in your screenshot):

1. Ignore the top **“Get a Token Here”** block (that’s for testing one account manually).
2. Scroll to **“Get a Token from eBay via Your Application”**.
3. Click **+ Add eBay Redirect URL** (table is empty until you do this).
4. Fill the form:

| eBay form field | Value |
|-----------------|-------|
| **Display Title** | `Manticore Asset Engine` |
| **Privacy Policy URL** | your website or tours worker URL |
| **Auth Accepted URL** | `https://manticore-3d-proxy.manticoreassetengine.workers.dev/api/ebay/oauth/callback` |
| **Auth Declined URL** | same URL is fine |
| **OAuth Enabled** | **Yes** |

5. Save. The table now shows a row — copy the **RuName** column (looks like
   `YourCompany-YourApp-PRD-abc123…`). That short string **is** the RuName.
   It is **not** the https URL. OAuth uses RuName as `redirect_uri`.

**Sandbox vs Production:** create a RuName in **both** environments if you test
sandbox keys. Sandbox RuNames and production RuNames are different rows.

### Application keys

developer.ebay.com → **Application Keys** → copy for the environment you use:

- **App ID (Client ID)** → `EBAY_CLIENT_ID`
- **Cert ID (Client Secret)** → `EBAY_CLIENT_SECRET`

OAuth scopes needed (enable on the app): `sell.inventory`, `sell.account`

### Worker secrets

```bash
cd server/manticore-3d-proxy
npx wrangler secret put EBAY_CLIENT_ID      # App ID
npx wrangler secret put EBAY_CLIENT_SECRET  # Cert ID
npx wrangler secret put EBAY_RUNAME         # paste the RuName STRING from the table
# only when using sandbox keys:
npx wrangler secret put EBAY_SANDBOX        # value: true
npx wrangler deploy
```

### Seller account (each user, in eBay)

My eBay → **Business policies** — create shipping, payment, and return policies
(required before publish).

### In-app flow

Settings → eBay → **Connect eBay account** → browser sign-in → returns to app →
**Load business policies** → set default **category ID** → item page → **List on eBay**.

### Troubleshooting: `unauthorized client` / `oauth client was not found` (401)

This almost always means **App ID environment mismatch**:

| Your keys from… | Worker must use… | RuName from… |
|-----------------|------------------|--------------|
| **Sandbox** tab on Application Keys | `EBAY_SANDBOX=true` | Sandbox → User Tokens |
| **Production** tab | do **not** set `EBAY_SANDBOX` | Production → User Tokens |

Also check:

- `EBAY_CLIENT_ID` = **App ID (Client ID)**, NOT Cert ID (Client Secret)
- `EBAY_RUNAME` = the **RuName string** from the table, NOT the https callback URL
- RuName and App ID must both be from the **same** environment (Sandbox or Production)
- Sandbox App IDs usually contain `-SBX-` in the name; Production has `-PRD-`

After fixing secrets: `npx wrangler deploy`. Verify:

```bash
curl -s -H "X-MAE-App: YOUR_APP_SECRET" \
  https://manticore-3d-proxy.manticoreassetengine.workers.dev/api/ebay/config
```

Should show `"sandbox": true/false` matching your keys and an `"authHost"` that matches
(`auth.sandbox.ebay.com` vs `auth.ebay.com`).

After saving the Redirect URL, open this in a browser (replace `YOUR_CLIENT_ID` and `YOUR_RUNAME`):

```
https://auth.ebay.com/oauth2/authorize?client_id=YOUR_CLIENT_ID&response_type=code&redirect_uri=YOUR_RUNAME&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope%2Fsell.inventory%20https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope%2Fsell.account&prompt=login
```

After you click Agree, the browser should hit our worker callback, then redirect to
`manticore://ebay/oauth?pending=…` (on phone) or show a redirect (on desktop).

## 7. Worker rate caps (RECOMMENDED before launch — 5 minutes)

The AI proxy now supports per-IP daily caps (12 3D submits, 30 appraisals)
that protect your fal.ai/OpenAI balance even if someone extracts the app
secret from the APK. Enable them:

```bash
cd server/manticore-3d-proxy
npx wrangler kv namespace create RATE
# paste the printed id into the commented [[kv_namespaces]] block in wrangler.toml
npx wrangler deploy
```

Also set hard spend limits in the fal.ai and OpenAI billing dashboards —
that's the final backstop no exploit can pass.

## Economy security model (what's already locked down in-app)

- Diamonds are mintable ONLY by: rewarded ads (+1 💎, max 20/day), the Pro
monthly grant (once per calendar month), and Google Play diamond packs
(idempotent per transaction id).
- Levels, quests, boosts, and the Lucky Spin pay coins/cosmetics only —
anything driven by data entry can be farmed and must never mint diamonds.
- The wallet in localStorage carries an integrity signature; hand-edited
wallets zero their diamonds/coins on load.

## Later (before heavy scale, not blocking launch)

- Play Integrity verification on both workers (the APK-embedded APP_SECRET
only deters casual abuse).
- Server-side IAP receipt validation if fraud ever shows up.
- AdMob server-side reward verification (SSV) once there's a backend with
user identity.

