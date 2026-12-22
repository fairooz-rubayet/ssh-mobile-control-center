const { spawn } = require('child_process');

function run(cmd, args, options = {}) {
  const timeoutMs = options.timeoutMs || 15000;
  const input = options.input;
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const stdio = options.stdio || (input !== undefined ? ['pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe']);
    const spawnOpts = { ...options };
    delete spawnOpts.input;
    const child = spawn(cmd, args, {
      windowsHide: true,
      ...spawnOpts,
      stdio
    });
    if (input !== undefined && child.stdin) {
      try { child.stdin.write(input); } catch {}
      try { child.stdin.end(); } catch {}
    }
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGTERM'); } catch {}
      setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 1000).unref?.();
      resolve({ ok: false, code: -1, stdout, stderr: stderr + '\n[TIMEOUT]', timedOut: true });
    }, timeoutMs);
    child.stdout.on('data', (d) => { stdout += d.toString(); if (stdout.length > 200000) stdout = stdout.slice(-200000); });
    child.stderr.on('data', (d) => { stderr += d.toString(); if (stderr.length > 100000) stderr = stderr.slice(-100000); });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, code: -1, stdout, stderr: stderr + '\n' + err.message, error: err.message });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, code, stdout, stderr, timedOut: false });
    });
  });
}

function runPS(script, options = {}) {
  return run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], options);
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

module.exports = { run, runPS, sleep };
