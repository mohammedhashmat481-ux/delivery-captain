/**
 * Expo CNG Android Config Plugin for DeliveryCaptain Customer App
 * Enforces android:allowBackup="false" and disables cleartext traffic in production builds
 * so Android Keystore tokens and customer order metadata remain protected.
 */
const { withAndroidManifest } = require('@expo/config-plugins');

module.exports = function withDeliveryCaptainCustomerAndroid(config) {
  return withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0];
    if (application && application.$) {
      application.$['android:allowBackup'] = 'false';
      application.$['android:usesCleartextTraffic'] = 'false';
    }
    return mod;
  });
};
