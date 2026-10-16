import type { CapacitorConfig } from '@capacitor/cli'

/**
 * Native app shell (Android and iPhone). The app opens the live website, so every site update reaches the apps at once
 * and sign-in cookies work the same as in a browser. Push notifications are the native feature that comes next.
 * The app id below becomes the permanent store id: change it BEFORE the first store upload, never after.
 */
const config: CapacitorConfig = {
  appId: 'online.junkjunkiesmarket.app',
  appName: 'Junk Junkies',
  webDir: 'dist',
  server: {
    url: 'https://junkjunkiesmarket.online',
    cleartext: false,
    allowNavigation: ['junkjunkiesmarket.online'],
    errorPath: 'offline.html',   // shown inside the app when the site cannot be reached (no signal): a plain page with a retry button, shipped inside the app
  },
  backgroundColor: '#000000',
  android: { allowMixedContent: false },
  ios: { contentInset: 'automatic', backgroundColor: '#000000' },
}

export default config
