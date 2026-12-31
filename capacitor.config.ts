import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mindtray.app',
  appName: 'Project MindTray',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
