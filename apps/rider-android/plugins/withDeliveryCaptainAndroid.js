/**
 * Expo CNG Android Config Plugin for DeliveryCaptain Rider
 * Enforces android:allowBackup="false" so Android Keystore / local SQLite offline queues
 * cannot be extracted via ADB backup.
 */
const { withAndroidManifest } = require('@expo/config-plugins');

module.exports = function withDeliveryCaptainAndroid(config) {
  return withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0];
    if (application && application.$) {
      application.$['android:allowBackup'] = 'false';
      application.$['android:usesCleartextTraffic'] = 'false';
    }
    return mod;
  });
};
