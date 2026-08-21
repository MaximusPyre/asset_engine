import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.manticore.assetengine',
  appName: 'Manticore Asset Engine',
  webDir: 'dist',
  backgroundColor: '#f1f5f9',
  android: {
    backgroundColor: '#f1f5f9',
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    CapacitorUpdater: {
      // Self-hosted rolling web updates (HTML/JS/CSS). Native changes still need APK.
      // "always" = download + apply as soon as a newer channel bundle exists.
      autoUpdate: 'always',
      updateUrl: 'https://manticore-ota.manticoreassetengine.workers.dev/api/updates',
      appReadyTimeout: 12000,
    },
  },
}

export default config
