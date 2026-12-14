const fs = require('fs');
const path = require('path');
const file = process.argv[2];

const vendor = [
  'core-combinator',
  'core-combinator-sdk',
  'lemon-contracts',
  'lemon-media-hub-neurons',
  'seasons-neurons',
  'space-sdk',
];

// Vendor packages are installed flat into apps/api/node_modules. Strip their
// cross-package @lemon/* file: dependencies so npm does not resolve them
// relative to the installed copy (which breaks with --install-links).
for (const name of vendor) {
  const pkgPath = path.join('vendor', name, 'package.json');
  if (!fs.existsSync(pkgPath)) continue;
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (pkg.dependencies) {
    for (const dep of Object.keys(pkg.dependencies)) {
      if (dep.startsWith('@lemon/')) delete pkg.dependencies[dep];
    }
  }
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
}

const p = JSON.parse(fs.readFileSync(file, 'utf8'));
p.dependencies = p.dependencies || {};
p.dependencies['@lemon/contracts'] = 'file:../../vendor/lemon-contracts';
p.dependencies['@lemon/core-combinator'] = 'file:../../vendor/core-combinator';
p.dependencies['@lemon/core-combinator-sdk'] = 'file:../../vendor/core-combinator-sdk';
p.dependencies['@lemon/media-hub-neurons'] = 'file:../../vendor/lemon-media-hub-neurons';
p.dependencies['@lemon/seasons-neurons'] = 'file:../../vendor/seasons-neurons';
p.dependencies['@lemon/space-sdk'] = 'file:../../vendor/space-sdk';
delete p.dependencies['lemon-universe'];
fs.writeFileSync(file, JSON.stringify(p, null, 2));
console.log('api deps rewritten:', Object.keys(p.dependencies).length, 'dependencies');
