// Embeds the app icon into the packaged .exe (electron-builder skips this when signAndEditExecutable is false).
const path = require('path');
module.exports = async (context) => {
  const { rcedit } = require('rcedit');
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  await rcedit(exe, { icon: path.join(__dirname, '..', 'build', 'icon.ico') });
  console.log('  • icon embedded into', path.basename(exe));
};
