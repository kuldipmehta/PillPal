import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.pillpal.familyapp',
  appName: 'PillPal',
  webDir: 'www/browser',
  server: { androidScheme: 'http' },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_pillpal',
      iconColor: '#0A5C63',
    },
    CapacitorUpdater: {
      autoUpdate: false,
      resetWhenUpdate: true,
    },
  },
};

export default config;
