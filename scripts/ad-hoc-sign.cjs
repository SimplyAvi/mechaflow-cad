// electron-builder afterPack hook. Apple Silicon refuses to run an app with no signature, and a
// real certificate is a paid step this project has not taken. With `mac.identity: null`
// electron-builder signs nothing and never searches a keychain, so the app is signed here with
// the ad-hoc identity `-`, which is a hash of the bundle: no certificate, no keychain.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function adHocSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
};
