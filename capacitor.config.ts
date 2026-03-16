import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.seemate.visionary',
  appName: 'SeeMate',
  webDir: 'dist',
  server: {
    // Allow inline media playback and WebRTC
    androidScheme: 'https',
  },
  ios: {
    // Required for camera and microphone access
    contentInset: 'always',
    allowsLinkPreview: false,
    scrollEnabled: false,
  },
  plugins: {},
};

export default config;
