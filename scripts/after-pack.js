const path = require('path');
const fs = require('fs');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;

  const rcedit = require('rcedit');
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const ico = path.join(__dirname, '../build/icon.ico');

  if (!fs.existsSync(exe)) {
    console.warn('afterPack: exe missing', exe);
    return;
  }
  if (!fs.existsSync(ico)) {
    console.warn('afterPack: icon missing', ico);
    return;
  }

  await rcedit(exe, {
    icon: ico,
    'version-string': {
      ProductName: 'School System',
      FileDescription: 'School System',
      CompanyName: 'Sky Link Institute Of Technology Muzaffarabad',
      LegalCopyright: 'Copyright © Sky Link Institute Of Technology Muzaffarabad'
    },
    'product-version': context.packager.appInfo.version || '1.0.1',
    'file-version': context.packager.appInfo.version || '1.0.1'
  });
  console.log('afterPack: icon stamped on', exe);
};
