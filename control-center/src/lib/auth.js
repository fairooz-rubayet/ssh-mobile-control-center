const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

function toWslPath(winPath) {
  const s = String(winPath).replace(/\\/g, '/');
  const m = s.match(/^([A-Za-z]):\/(.*)$/);
  if (!m) return s;
  return `/mnt/${m[1].toLowerCase()}/${m[2]}`;
}

function shQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

function makeAskpassScripts(passwordFile) {
  if (!passwordFile) throw new Error('Password file is required for password-file auth.');
  const resolved = path.resolve(passwordFile);
  if (!fs.existsSync(resolved)) throw new Error(`Password file not found: ${resolved}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smcc-askpass-'));
  const cmdPath = path.join(dir, 'askpass.cmd');
  const shPath = path.join(dir, 'askpass.sh');
  // Scripts read the local password file at runtime. No password is embedded.
  // The password file path is written inside a protected temp script (not passed on process argv).
  fs.writeFileSync(cmdPath, `@echo off\r\ntype "${resolved.replace(/"/g, '')}"\r\n`, { mode: 0o700 });
  fs.writeFileSync(shPath, `#!/bin/bash\ntr -d '\\r\\n' < ${shQuote(toWslPath(resolved))}\n`, { mode: 0o700 });
  try { fs.chmodSync(shPath, 0o700); } catch {}
  try { fs.chmodSync(cmdPath, 0o700); } catch {}
  try {
    if (process.platform === 'win32') {
      // Best-effort: restrict to current user. Ignore failures.
      const user = process.env.USERNAME;
      if (user) spawnSync('icacls', [dir, '/inheritance:r', '/grant:r', `${user}:(OI)(CI)F`], { windowsHide: true, stdio: 'ignore' });
    }
  } catch {}
  return {
    dir,
    cmdPath,
    shPath,
    shPathWsl: toWslPath(shPath),
    cleanup() {
      for (const p of [cmdPath, shPath]) { try { fs.unlinkSync(p); } catch {} }
      try { fs.rmdirSync(dir); } catch {}
    }
  };
}

function readPasswordFile(passwordFile) {
  const resolved = path.resolve(passwordFile);
  if (!fs.existsSync(resolved)) throw new Error(`Password file not found: ${resolved}`);
  return fs.readFileSync(resolved, 'utf8').replace(/[\r\n]/g, '');
}

module.exports = { makeAskpassScripts, readPasswordFile, toWslPath, shQuote };
