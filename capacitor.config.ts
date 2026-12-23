import 'dotenv/config';
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.rupam.drivevault',
  appName: 'DriveVault',
  webDir: 'dist',
  plugins: {
    GoogleSignIn: {
      androidClientId: process.env.CAPACITOR_ANDROID_CLIENT_ID || '',
      serverClientId: process.env.VITE_GOOGLE_WEB_CLIENT_ID || ''
    }
  }
};

export default config;
