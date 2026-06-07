# Release Checklist — v1.1.0 (free, no ads, Pro unlock)

This release is **free with a one-time Manticore Pro unlock** (Google Play
Billing). **Ads are disabled** for now (`ADS_ENABLED = false`) — the app ships
completely ad-free and carries no advertising permissions. The ad code stays in
the project so ads can be switched on in a later version once the app is listed.

Artifact to upload: `android/app/build/outputs/bundle/release/app-release.aab`
(versionCode **4**, versionName **1.1.1**).

Native debug symbols are bundled automatically (`ndk.debugSymbolLevel` in
`android/app/build.gradle`). Re-uploading the AAB should clear the Play Console
warning about missing debug symbols.

## Privacy policy URL (required)

A hostable policy page lives at `public/privacy-policy.html` (source of truth:
`PRIVACY_POLICY.md`). You need a **public HTTPS URL** for Play Console → App
content → Privacy policy.

**Easiest options:**

1. **GitHub Pages** (if this repo is on GitHub): enable Pages from the `main`
   branch, folder `/public` or root with the file copied — URL becomes something
   like `https://<user>.github.io/manticore-asset-engine/privacy-policy.html`
2. **Your domain**: upload `public/privacy-policy.html` to
   `https://manticore.technology/privacy-policy.html` (or similar)
3. **Google Sites / Notion public page**: paste the content from
   `PRIVACY_POLICY.md`

Until hosted, the file is also copied into `dist/privacy-policy.html` when you
run `npm run build` (for static hosting of the web build output).

---

## A. Set up payments (do this now)

> The `pro_unlock` product can only be created in Play Console **after** an app
> bundle that includes the billing library has been uploaded to a track. The
> v1.1.0 AAB includes it.

1. [ ] **Upload the AAB** to a track (Internal testing is best for trying
       purchases). Play Console → Testing → Internal testing → Create release →
       upload `app-release.aab` → roll out.
2. [ ] **Create the product.** Play Console → Monetize → Products →
       **In-app products** → Create product:
       - Product ID: **`pro_unlock`** (must match exactly)
       - Name: e.g. "Manticore Pro"
       - Description: what Pro unlocks
       - Price: e.g. $14.99
       - **Activate** the product.
3. [ ] **License testers** (test purchases for free): Play Console → Setup →
       License testing → add the Google account(s) that will install from the
       internal-testing link. Testers see a "Test card, always approves" payment
       method and are not charged.
4. [ ] **Fill the payments profile** if you haven't already (Play Console →
       Setup → Payments profile) — required to sell anything.

## B. Test the purchase (on the internal-testing build)

> Real billing only works for an app **installed from the Play internal-testing
> link** with a license-tester account — not a sideloaded APK.

5. [ ] Install via the internal-testing opt-in link on a tester device.
6. [ ] Hit a Pro feature or the Settings "Unlock Pro" button → the real Google
       Play purchase sheet appears with the test card.
7. [ ] Complete purchase → ads stay gone, all features unlock, valuation shows,
       capacity limits lifted.
8. [ ] Reinstall the app → tap **Restore purchase** → Pro is re-granted.

## C. Store listing / policy
9. [ ] **Privacy policy URL**: host `PRIVACY_POLICY.md` publicly and paste the
       URL in Play Console → App content → Privacy policy.
10. [ ] **Ads declaration**: App content → Ads → **"No, my app does not contain
       ads"** (true for this release).
11. [ ] **Data safety**: inventory is on-device only and not collected; no ads
       SDK is active. Declare accordingly.
12. [ ] **Native debug symbols**: upload versionCode **4** AAB. Gradle is
       configured to bundle symbols when available. ML Kit ships pre-stripped
       native libs, so Play may still show a recommendation warning — safe to
       ignore and publish. Java/Kotlin crashes are covered by the R8 mapping
       file already inside the bundle.
13. [ ] Promote from internal testing → production when satisfied.

---

## Free-tier limits (`src/features/pro/config.ts`)
- Buildings: 1 · Rooms: 5 · Boxes: 25 · Items: unlimited

## Later: turning ads ON (a future version)
1. Set `ADS_ENABLED = true` in `src/features/pro/config.ts`.
2. Create an AdMob app + Banner unit; put real ids in `src/features/ads/ads.ts`
   (`AD_BANNER_UNIT_ID`, `AD_IS_TESTING = false`) and the real AdMob app id in
   `AndroidManifest.xml`.
3. **Delete** the `tools:node="remove"` ad-permission block in
   `AndroidManifest.xml`.
4. Update the Play "Ads" + "Data safety" declarations; bump versionCode; ship.
