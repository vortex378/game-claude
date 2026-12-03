import type { CapacitorConfig } from '@capacitor/cli';

// Change appId to a reverse domain you own before the first store submission;
// it can never be changed once the app is published.
const config: CapacitorConfig = {
  appId: 'com.getawaygame.app',
  appName: 'Nightshift Legends',
  webDir: 'dist',
  backgroundColor: '#04050b',
  android: { backgroundColor: '#04050b' },
  ios: { backgroundColor: '#04050b', contentInset: 'never' },
};

export default config;
