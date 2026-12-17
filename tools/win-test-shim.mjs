// GENERATED from acidlemon-kit/packages/win-test-shim. Do not edit here: change it in the kit and run scripts/sync-win-test-shim.ps1.
// acidlemon-kit/packages/win-test-shim v1.0.0
// Lets the Linux-written Node test suites run unchanged on Windows. Does nothing on Linux or macOS, so CI is unaffected.
// Use from a repo: node --import ./tools/win-test-shim.mjs --test ...   (the copy in tools/ is synced from the kit; do not edit it there)
// 1. import('C:\\...') and other drive-letter specifiers become file:// URLs.
// 2. fs.promises.symlink falls back to a junction (folders) or a hard link / copy (files), which need no admin rights.
// 3. File URLs with a drive-letter scheme and Python 3 launcher names work on Windows.
// 4. CHROME and CHROME_PATH point at the local Playwright Chromium when unset, so tests that look for /usr/bin/google-chrome run.
import childProcess from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { register, syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';

if (process.platform === 'win32') {
  const hook = `export async function resolve(specifier, context, next) {
  if (/^[a-zA-Z]:[\\\\/]/.test(specifier)) {
    const { pathToFileURL } = await import('node:url');
    return next(pathToFileURL(specifier).href, context);
  }
  return next(specifier, context);
}`;
  register('data:text/javascript,' + encodeURIComponent(hook), pathToFileURL('./'));

  const realSymlink = fs.promises.symlink;
  fs.promises.symlink = async (target, link, type) => {
    if ((await fs.promises.stat(target)).isDirectory()) return realSymlink(target, link, 'junction');
    return fs.promises.link(target, link).catch(() => fs.promises.copyFile(target, link));
  };
  const readFile = fs.promises.readFile;
  fs.promises.readFile = (file, ...args) => {
    // URL interprets an absolute Windows path as a URL with a drive-letter scheme.
    const drivePath = file instanceof URL && /^[a-z]:[\\/]/i.test(file.href);
    return readFile(drivePath ? pathToFileURL(decodeURIComponent(file.href.replace(/%(?![a-f0-9]{2})/gi, '%25'))) : file, ...args);
  };

  const launcher = path.join(
    process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
    'Programs', 'Python', 'Launcher', 'py.exe',
  );
  const pythonCommand = fs.existsSync(launcher) ? launcher : 'python';
  const pythonArgs = args => pythonCommand === launcher ? ['-3', ...args] : args;
  const { spawnSync, execFileSync } = childProcess;
  childProcess.spawnSync = (command, args, options) => {
    const result = spawnSync(command, args, options);
    if (command === 'python3' && Array.isArray(args) && result.error?.code === 'ENOENT') {
      return spawnSync(pythonCommand, pythonArgs(args), options);
    }
    return result;
  };
  childProcess.execFileSync = (command, args, options) => {
    try {
      return execFileSync(command, args, options);
    } catch (error) {
      if (command !== 'python3' || !Array.isArray(args) || error.code !== 'ENOENT') throw error;
      return execFileSync(pythonCommand, pythonArgs(args), options);
    }
  };
  syncBuiltinESMExports();

  if (!process.env.CHROME || !process.env.CHROME_PATH) {
    const root = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'ms-playwright');
    let found = '';
    try {
      const dirs = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse();
      for (const d of dirs) {
        const exe = path.join(root, d, 'chrome-win64', 'chrome.exe');
        if (fs.existsSync(exe)) { found = exe; break; }
      }
    } catch { /* no Playwright browsers installed */ }
    if (found) {
      process.env.CHROME ||= found;
      process.env.CHROME_PATH ||= found;
    }
  }
}
