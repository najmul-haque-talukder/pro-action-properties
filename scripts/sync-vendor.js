const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'node_modules', '@flaticon', 'flaticon-uicons');
const destDir = path.join(rootDir, 'public', 'vendor', 'flaticon');

if (fs.existsSync(srcDir)) {
  for (const sub of ['css', 'webfonts']) {
    const from = path.join(srcDir, sub);
    const to = path.join(destDir, sub);
    if (fs.existsSync(from)) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.cpSync(from, to, { recursive: true, force: true });
    }
  }
  console.log('Synced Flaticon UIcons to public/vendor/flaticon');
}
