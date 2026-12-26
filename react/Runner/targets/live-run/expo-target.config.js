/** The iPhone Live Activity of a run. `npx expo prebuild` adds it to the Xcode project. */
const APP_GROUPS = 'com.apple.security.application-groups';

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'widget',
  name: 'LiveRun',
  displayName: 'ZoneRuns',
  // Permanent: it is registered with Apple.
  bundleIdentifier: '.liverun',
  deploymentTarget: '16.2',
  // The folder it shares with the app, for the map of the run.
  entitlements: { [APP_GROUPS]: config.ios.entitlements[APP_GROUPS] },
});
