import type { CapacitorConfig } from '@capacitor/cli';
export default {
  appId: 'tech.redtape.wegmarke', appName: 'Wegmarke', webDir: 'dist',
  plugins: { LocalNotifications: { smallIcon: 'ic_stat_wegmarke', iconColor: '#1e5a47' } },
} satisfies CapacitorConfig;
