import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.pkset.app',
  appName: 'PK Chat',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
