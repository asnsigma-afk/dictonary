'use strict';

/**
 * Builds the Windows x64 portable app in release/ and zips it.
 * @electron/packager applies the .ico and version metadata with resedit,
 * so no Windows machine or Wine is needed.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const RELEASE = path.join(ROOT, 'release');
const pkg = require(path.join(ROOT, 'package.json'));
const electronVersion = String(pkg.devDependencies.electron).replace(/^[^0-9]*/, '');
const zipName = `Lexicon-${pkg.version}-win-x64.zip`;
const zipPath = path.join(RELEASE, zipName);

function createAndVerifyZip() {
  if (process.platform === 'win32') {
    // Windows 10+ includes bsdtar, which writes standard zip files.
    execFileSync('tar.exe', ['-a', '-c', '-f', zipPath, 'Lexicon'], { cwd: RELEASE, stdio: 'inherit' });
    const listing = execFileSync('tar.exe', ['-tf', zipPath], { encoding: 'utf8' });
    if (!listing.includes('Lexicon/Lexicon.exe') || !listing.includes('Lexicon/resources/app.asar')) {
      throw new Error('Zip verification failed: expected app files are missing.');
    }
    return;
  }
  execFileSync('zip', ['-r', '-q', '-6', zipPath, 'Lexicon'], { cwd: RELEASE, stdio: 'inherit' });
  execFileSync('unzip', ['-tqq', zipPath], { stdio: 'inherit' });
}

function cleanRelease() {
  fs.mkdirSync(RELEASE, { recursive: true });
  for (const entry of fs.readdirSync(RELEASE)) {
    if (entry === 'Lexicon' || entry === zipName) continue;
    fs.rmSync(path.join(RELEASE, entry), { recursive: true, force: true });
  }
}

async function main() {
  const { packager } = await import('@electron/packager');

  cleanRelease();

  const iconPath = path.join(ROOT, 'assets', 'icon.ico');
  if (!fs.existsSync(iconPath)) throw new Error('Missing assets/icon.ico. Run npm run build:icons first.');

  console.log(`Packaging Lexicon ${pkg.version} (Electron ${electronVersion}, win32 x64)...`);
  const appPaths = await packager({
    dir: ROOT,
    out: RELEASE,
    name: 'Lexicon',
    executableName: 'Lexicon',
    platform: 'win32',
    arch: 'x64',
    electronVersion,
    overwrite: true,
    asar: true,
    prune: true,
    icon: iconPath,
    appVersion: pkg.version,
    buildVersion: pkg.version,
    appCopyright: 'Copyright © 2026 asnsigma-afk',
    win32metadata: {
      CompanyName: 'asnsigma-afk',
      FileDescription: 'Lexicon — English Dictionary',
      OriginalFilename: 'Lexicon.exe',
      ProductName: 'Lexicon',
      InternalName: 'Lexicon',
      'requested-execution-level': 'asInvoker',
    },
    // Ship only the runtime app: no build scripts, node_modules, dev files or release output.
    ignore: [
      /^\/release($|\/)/,
      /^\/scripts($|\/)/,
      /^\/node_modules($|\/)/,
      /^\/data\/extras\.json$/,
      /^\/README\.md$/,
      /^\/package-lock\.json$/,
      /^\/docs($|\/)/,
      /^\/\.[^/]+($|\/)/,
    ],
  });

  if (!appPaths || !appPaths.length) throw new Error('Packager returned no output path.');
  const builtDir = appPaths[0];
  const finalDir = path.join(RELEASE, 'Lexicon');
  if (path.resolve(builtDir) !== path.resolve(finalDir)) {
    fs.rmSync(finalDir, { recursive: true, force: true });
    fs.renameSync(builtDir, finalDir);
  }

  const exePath = path.join(finalDir, 'Lexicon.exe');
  if (!fs.existsSync(exePath)) throw new Error(`Missing executable: ${exePath}`);

  fs.rmSync(zipPath, { force: true });
  console.log('Zipping release...');
  createAndVerifyZip();

  const sizeMb = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  const zipStat = fs.statSync(zipPath);
  console.log('');
  console.log('Windows build ready');
  console.log(`  app:  ${path.relative(ROOT, finalDir)}/`);
  console.log(`  exe:  ${path.relative(ROOT, exePath)} (${sizeMb(fs.statSync(exePath).size)})`);
  console.log(`  zip:  ${path.relative(ROOT, zipPath)} (${sizeMb(zipStat.size)})`);
}

main().catch((error) => {
  console.error('Packaging failed:', error);
  process.exit(1);
});
