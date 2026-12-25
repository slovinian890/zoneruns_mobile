/** The iPhone Live Activity of a run. `npx expo prebuild` adds it to the Xcode project. */
/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  type: 'widget',
  name: 'LiveRun',
  displayName: 'ZoneRuns',
  // Permanent: it is registered with Apple.
  bundleIdentifier: '.liverun',
  deploymentTarget: '16.2',
};
