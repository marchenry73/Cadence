import type { CapacitorConfig } from '@capacitor/cli'

/**
 * The whole web build is bundled inside the APK and served from https://localhost
 * by the WebView. That origin is a secure context, so crypto.subtle and IndexedDB
 * both work, and nothing is ever fetched over the network.
 */
const config: CapacitorConfig = {
  appId: 'org.caya.checkin',
  appName: 'CAYA Check-In',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    captureInput: true,
  },
  server: {
    androidScheme: 'https',
  },
}

export default config
