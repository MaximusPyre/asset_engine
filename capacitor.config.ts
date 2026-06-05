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
}

export default config
