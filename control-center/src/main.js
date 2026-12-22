const { app, BrowserWindow, ipcMain, shell, dialog, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const { Monitor } = require('./lib/monitor');
const { ConnectionManager } = require('./lib/connection');
const { VncBridge } = require('./lib/bridge');
const cfg = require('./lib/config');
const { run, sleep } = require('./lib/exec');
const { makeAskpassScripts, readPasswordFile, shQuote } = require('./lib/auth');

let win = null;
let monitor = null;
let conn = null;
let bridge = null;
let pollTimer = null;
let polling = false;
let logs = [];
const MAX_LOGS = 500;

function log(msg, level='info') {
  const entry = { ts: new Date().toISOString(), level, msg: String(msg) };
  logs.push(entry);
  if (logs.length > MAX_LOGS) logs = logs.slice(-MAX_LOGS);
  console.log(`[${entry.level}] ${entry.msg}`);
  if (win && !win.isDestroyed()) win.webContents.send('log', entry);
}
function logWrap(m, level) { log(m, level); }

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 960,
    minWidth: 1180,
    minHeight: 760,
    backgroundColor: '#111418',
    title: cfg.DEVICE_NAME ? (cfg.DEVICE_NAME + ' - Control Center') : 'SSH Mobile Control Center',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => { win = null; });
}

async function startPolling() {
  if (pollTimer) return;
  const tick = async () => {
    if (polling) return;
    polling = true;
    try {
      const data = await monitor.poll();
      send('metrics', data);
      if (!data.ok) log('Monitor: ' + data.error, 'warn');
    } catch (e) {
      log('Monitor exception: ' + e.message, 'error');
      send('metrics', { ok:false, error: e.message, ts: Date.now() });
    } finally {
      polling = false;
    }
  };
  await tick();
  pollTimer = setInterval(tick, cfg.POLL_MS);
}

function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  polling = false;
}

async function doConnect() {
  log('Connect requested');
  send('status', { ...conn.status(), phase: 'connecting' });
  await conn.connect();
  await bridge.start(cfg.BRIDGE_PORT);
  conn.state.bridge = true;
  send('status', conn.status());
  await startPolling();
  return conn.status();
}

async function doDisconnect() {
  log('Disconnect requested');
  stopPolling();
  await bridge.stop();
  conn.state.bridge = false;
  await conn.disconnect();
  send('status', conn.status());
  return conn.status();
}

function setupIpc() {
  ipcMain.handle('get-config', () => cfg.toPublicSummary());
  ipcMain.handle('get-status', async () => {
    try { return await conn.quickStatus(); } catch (e) { return { ...conn.status(), error: e.message }; }
  });
  ipcMain.handle('get-logs', () => logs.slice(-300));
  ipcMain.handle('clear-logs', () => { logs = []; return true; });
  ipcMain.handle('connect', async () => { try { return { ok:true, status: await doConnect() }; } catch(e) { log(e.message,'error'); return { ok:false, error:e.message, status: conn.status() }; } });
  ipcMain.handle('disconnect', async () => { try { return { ok:true, status: await doDisconnect() }; } catch(e) { log(e.message,'error'); return { ok:false, error:e.message, status: conn.status() }; } });
  ipcMain.handle('refresh-metrics', async () => { try { const d = await monitor.poll(); send('metrics', d); return d; } catch(e) { return {ok:false,error:e.message}; } });
  ipcMain.handle('copy-text', (_e, text) => { clipboard.writeText(String(text||'')); return true; });
  ipcMain.handle('open-ssh-terminal', async () => {
    const auth = (cfg.SSH_AUTH_MODE && cfg.SSH_AUTH_MODE !== 'auto') ? cfg.SSH_AUTH_MODE
      : (cfg.SSH_KEY_PATH && fs.existsSync(cfg.SSH_KEY_PATH)) ? 'key'
      : (cfg.PASSWORD_FILE && fs.existsSync(cfg.PASSWORD_FILE)) ? 'password-file' : 'agent';
    const sshArgs = [];
    if (!cfg.SSH_STRICT_HOST_KEY_CHECKING) sshArgs.push('-o','StrictHostKeyChecking=no','-o','UserKnownHostsFile=/dev/null');
    if (cfg.SSH_PORT && cfg.SSH_PORT !== 22) sshArgs.push('-p', String(cfg.SSH_PORT));
    if (auth === 'key') sshArgs.push('-i', cfg.SSH_KEY_PATH, '-o','IdentitiesOnly=yes');
    else if (auth === 'password-file') sshArgs.push('-o','PreferredAuthentications=password','-o','PubkeyAuthentication=no');
    const target = cfg.SSH_USER + '@' + cfg.SSH_HOST;
    let bashCmd;
    let askpass = null;
    if (auth === 'password-file') {
      if (!cfg.PASSWORD_FILE) throw new Error('Password file auth selected but no password file is configured.');
      askpass = makeAskpassScripts(cfg.PASSWORD_FILE);
      // Askpass script is a random temp file; password/path are not passed on process argv.
      bashCmd = "export SSH_ASKPASS_REQUIRE=force SSH_ASKPASS=" + shQuote(askpass.shPathWsl) + " DISPLAY=:0; exec ssh " + sshArgs.map(shQuote).join(' ') + " " + shQuote(target);
    } else {
      bashCmd = "exec ssh " + sshArgs.map(shQuote).join(' ') + " " + shQuote(target);
    }
    const cmd = `wsl.exe -u ${cfg.WSL_USER || 'root'} -e bash -lc ${JSON.stringify(bashCmd)}`;
    await run('cmd.exe', ['/c', 'start', 'SSH Terminal', 'cmd.exe', '/k', cmd], { timeoutMs: 10000 });
    // Note: temp askpass script may be needed by the interactive terminal session; cleanup is best-effort delayed.
    if (askpass) setTimeout(() => { try { askpass.cleanup(); } catch {} }, 10 * 60 * 1000);
    log('Opened SSH terminal window');
    return true;
  });
  ipcMain.handle('service-action', async (_e, { action, service }) => {
    const allowed = Array.isArray(cfg.MONITOR_SERVICES) && cfg.MONITOR_SERVICES.length ? cfg.MONITOR_SERVICES : ['sshd','phosh-headless','wayvnc','NetworkManager','pipewire'];
    const allowedActions = ['restart','status'];
    if (!allowed.includes(service)) return { ok:false, error:'Service not allowed' };
    if (!allowedActions.includes(action)) return { ok:false, error:'Action not allowed' };
    if (action === 'restart') {
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning', buttons: ['Cancel', 'Restart'], defaultId: 0, cancelId: 0,
        title: 'Confirm restart',
        message: `Restart ${service}?`,
        detail: `This will restart ${service} on the device. Remote desktop may disconnect briefly. SSH will not be stopped.`
      });
      if (response !== 1) return { ok:false, cancelled:true };
    }
    log(`Service action: ${action} ${service}`);
    const auth = (cfg.SSH_AUTH_MODE && cfg.SSH_AUTH_MODE !== 'auto') ? cfg.SSH_AUTH_MODE
      : (cfg.SSH_KEY_PATH && fs.existsSync(cfg.SSH_KEY_PATH)) ? 'key'
      : (cfg.PASSWORD_FILE && fs.existsSync(cfg.PASSWORD_FILE)) ? 'password-file' : 'agent';
    const sshArgs = [];
    if (!cfg.SSH_STRICT_HOST_KEY_CHECKING) sshArgs.push('-o','StrictHostKeyChecking=no','-o','UserKnownHostsFile=/dev/null');
    sshArgs.push('-o','ConnectTimeout=8');
    if (cfg.SSH_PORT && cfg.SSH_PORT !== 22) sshArgs.push('-p', String(cfg.SSH_PORT));
    if (auth === 'key') sshArgs.push('-i', cfg.SSH_KEY_PATH, '-o','IdentitiesOnly=yes');
    else if (auth === 'password-file') sshArgs.push('-o','PreferredAuthentications=password','-o','PubkeyAuthentication=no');
    sshArgs.push(cfg.SSH_USER + '@' + cfg.SSH_HOST);

    const remoteCmd = action === 'status'
      ? `systemctl status ${service} --no-pager | head -20`
      : `systemctl restart ${service} && echo SERVICE_RESTARTED`;
    const restartRemote = action === 'status'
      ? remoteCmd
      : `if sudo -n true 2>/dev/null; then sudo -n systemctl restart ${service} && echo SERVICE_RESTARTED; else sudo -S -p '' systemctl restart ${service} && echo SERVICE_RESTARTED; fi`;

    const q = (v) => shQuote(v);
    const sshCmd = 'ssh ' + sshArgs.map(q).join(' ') + ' ' + q(restartRemote);
    let askpass = null;
    let bashCmd;
    let stdinInput;
    if (auth === 'password-file') {
      if (!cfg.PASSWORD_FILE) return { ok:false, error:'Password file not configured' };
      askpass = makeAskpassScripts(cfg.PASSWORD_FILE);
      // SSH auth uses askpass temp script. For sudo -S fallback, password is piped via stdin (not argv).
      bashCmd = "export SSH_ASKPASS_REQUIRE=force SSH_ASKPASS=" + q(askpass.shPathWsl) + " DISPLAY=:0; setsid -w " + sshCmd;
      // Only provide stdin password for restart (sudo -S fallback may need it). Harmless for status.
      if (action === 'restart') {
        try { stdinInput = readPasswordFile(cfg.PASSWORD_FILE) + '\n'; } catch (e) { askpass.cleanup(); return { ok:false, error: e.message }; }
      }
    } else {
      bashCmd = "setsid -w " + sshCmd;
    }
    let r;
    try {
      r = await run('wsl.exe', ['-u', cfg.WSL_USER || 'root', '-e','bash','-lc', bashCmd], { timeoutMs: 25000, input: stdinInput });
    } finally {
      if (askpass) askpass.cleanup();
    }
    const out = (r.stdout||'').replace(/Warning: Permanently added[^\n]*\n?/g,'').trim().slice(0,2000);
    const err = (r.stderr||'').replace(/Warning: Permanently added[^\n]*\n?/g,'').replace(/.*password.*/gi,'[redacted]').trim().slice(0,1000);
    if (r.ok) { log(`Service ${action} ${service}: ok`); return { ok:true, output: out }; }
    log(`Service ${action} ${service} failed`, 'error');
    return { ok:false, error: err || 'Command failed', output: out };
  });
  ipcMain.handle('export-diagnostics', async () => {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Export diagnostics',
      defaultPath: path.join(cfg.BASE_DIR, `daisy-diagnostics-${Date.now()}.txt`),
      filters: [{ name: 'Text', extensions: ['txt'] }]
    });
    if (canceled || !filePath) return { ok:false, cancelled:true };
    const status = await conn.quickStatus().catch(e=>({error:e.message}));
    const payload = {
      exportedAt: new Date().toISOString(),
      status,
      lastMetrics: monitor.lastGood ? { ...monitor.lastGood, raw: undefined } : null,
      logs: logs.slice(-200).map(l => ({...l, msg: String(l.msg).replace(/password[^\s]*/gi,'[redacted]')}))
    };
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
    log('Diagnostics exported to ' + filePath);
    return { ok:true, filePath };
  });
  ipcMain.handle('open-external', async (_e, url) => {
    const allowed = ['https://tigervnc.org/','https://www.realvnc.com/en/connect/download/viewer/'];
    if (allowed.includes(url)) await shell.openExternal(url);
    return true;
  });
}

app.whenReady().then(async () => {
  monitor = new Monitor((m,l)=>log(m,l));
  conn = new ConnectionManager((m,l)=>log(m,l));
  bridge = new VncBridge((m,l)=>log(m,l));
  setupIpc();
  createWindow();
  log(cfg.DEVICE_NAME + ' Control Center started');
  // Start local bridge early (localhost only) so viewer can connect when tunnel exists.
  try { await bridge.start(cfg.BRIDGE_PORT); conn.state.bridge = true; } catch (e) { log('Bridge start failed: ' + e.message, 'error'); }
  // initial status probe (non-blocking)
  conn.quickStatus().then(async (s) => {
    send('status', s);
    // If already connected (tunnel+ssh up), start monitoring automatically.
    if (s.connected) { log('Existing connection detected; starting monitoring.'); startPolling().catch(e=>log('Auto-poll start failed: '+e.message,'warn')); }
  }).catch(e => log('Initial status probe: '+e.message,'warn'));
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', async () => {
  try { stopPolling(); } catch {}
  try { await bridge.stop(); } catch {}
  try { await conn.stopTunnel(); } catch {}
  if (process.platform !== 'darwin') app.quit();
});
