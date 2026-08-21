# Manticore OTA (Capgo self-hosted)

Rolling **web-asset** updates for the Capacitor app — HTML/JS/CSS without a new APK.

Native / plugin / Gradle changes still need `npm run android:install` (or Play).

## Endpoints

| Method | Path | Who |
|--------|------|-----|
| POST | `/api/updates` | Capgo plugin (auto) |
| GET | `/bundles/:version.zip` | Capgo download |
| PUT | `/api/bundles/:version` | Publish script (Bearer) |
| PUT | `/api/channel` | Publish script (Bearer) |

## Publish a rolling release

```bash
# from repo root (Node 20+)
npm run ota:publish
```

This builds `dist/`, zips with `@capgo/cli`, uploads to R2 via the worker, and sets the production channel.

## First install

Devices need an APK that includes `@capgo/capacitor-updater` once. After that, UI fixes can ship with `ota:publish` only.
