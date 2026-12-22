const { spawn } = require('child_process');
const net = require('net');
const path = require('path');
const fs = require('fs');
const { run, sleep } = require('./exec');
const cfg = require('./config');

function shellQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

class ConnectionManager {
  constructor(logger) {
    this.log = logger || (()=>{});
    this.tunnelProc = null;
    this.localForwardProc = null;
    this.connecting = false;
    this.onPhase = null;
    this.state = { connected: false, phase: 'idle', device: null, ssh: false, tunnel: false, bridge: false, error: null };
  }

  status() { return { ...this.state, hasTunnelProc: !!this.tunnelProc }; }

  notifyPhase() { if (typeof this.onPhase === 'function') { try { this.onPhase(this.status()); } catch {} } }

  get mode() { return cfg.TRANSPORT || cfg.MODE || 'usb-wsl'; }
  get isUsb() { return this.mode === 'usb-wsl'; }
  get isWifi() { return this.mode === 'wifi'; }
  get isDirect() { return this.mode === 'direct'; }

  _resolveAuthMode() {
    const mode = cfg.SSH_AUTH_MODE;
    if (mode && mode !== 'auto') return mode;
    if (cfg.SSH_KEY_PATH && fs.existsSync(cfg.SSH_KEY_PATH)) return 'key';
    if (cfg.PASSWORD_FILE && fs.existsSync(cfg.PASSWORD_FILE)) return 'password-file';
    return 'agent';
  }

  _sshCommonArgs() {
    const args = [];
    if (!cfg.SSH_STRICT_HOST_KEY_CHECKING) {
      args.push('-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null');
    }
    args.push('-o', 'ConnectTimeout=8');
    if (cfg.SSH_PORT && cfg.SSH_PORT !== 22) args.push('-p', String(cfg.SSH_PORT));
    for (const a of (cfg.SSH_EXTRA_ARGS || [])) args.push(a);
    return args;
  }

  _sshTarget() { return `${cfg.SSH_USER}@${cfg.SSH_HOST}`; }

  _wslPrefixArgs() {
    const args = [];
    if (cfg.WSL_DISTRIBUTION) args.push('-d', cfg.WSL_DISTRIBUTION);
    args.push('-u', cfg.WSL_USER || 'root', '-e', 'bash', '-lc');
    return args;
  }

  _hostSshPasswordEnv() {
    // For Windows OpenSSH askpass. Uses local helper script file path, no secret in args.
    return { ...process.env, SSH_ASKPASS: cfg.ASKPASS_WIN, SSH_ASKPASS_REQUIRE: 'force', DISPLAY: '1' };
  }

  async listUsb() {
    const usbipd = cfg.USBIPD_PATH || 'usbipd';
    const r = await run('powershell.exe', ['-NoProfile','-Command', `& '${String(usbipd).replace(/'/g, "''")}' list 2>&1 | Out-String -Width 400`], { timeoutMs: 10000 });
    const out = r.stdout || '';
    const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const vid = esc((cfg.USB_EXPECTED_VID_PID || '18d1:d001').toLowerCase());
    const fbVid = esc((cfg.USB_FASTBOOT_VID_PID || '18d1:d00d').toLowerCase());
    const re = new RegExp(`^\\s*(\\d+-\\d+)\\s+(${vid})\\s+.*?\\s+(Shared|Attached|Not shared)\\s*$`, 'mi');
    const fbRe = new RegExp(`^\\s*(\\d+-\\d+)\\s+(${fbVid})\\s+.*?\\s+(Shared|Attached|Not shared)\\s*$`, 'mi');
    const m = out.match(re);
    const fb = out.match(fbRe);
    return { ok: r.ok, raw: out.slice(0,2000), daisy: m ? { busid:m[1], vidpid:m[2], state:m[3] } : null, fastboot: fb ? { busid:fb[1], vidpid:fb[2], state:fb[3] } : null };
  }

  async listUsbSafe() {
    let last;
    for (let i=0;i<3;i++){
      try { return await this.listUsb(); } catch(e){ last=e; }
      await sleep(500);
    }
    return this.listUsb();
  }

  async ensureAttached() {
    this.state.phase = 'usb';
    const usb = await this.listUsbSafe();
    const expected = (cfg.USB_EXPECTED_VID_PID || '18d1:d001').toLowerCase();
    const fastboot = (cfg.USB_FASTBOOT_VID_PID || '18d1:d00d').toLowerCase();
    if (usb.fastboot && !usb.daisy) throw new Error(`Device is in fastboot mode (${fastboot}), not a booted Linux/SSH environment.`);
    if (!usb.daisy) throw new Error(`USB device (${expected}) not found. Connect the device (booted, with USB networking enabled).`);
    this.state.device = usb.daisy;
    const usbipd = cfg.USBIPD_PATH || 'usbipd';
    if (usb.daisy.state === 'Not shared') {
      this.log('USB device not shared; requesting admin bind (UAC may appear)...');
      await run('powershell.exe', ['-NoProfile','-Command', `Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile','-Command',"& '${String(usbipd).replace(/'/g, "''")}' bind --busid ${usb.daisy.busid}"`], { timeoutMs: 60000 });
      const usb2 = await this.listUsb();
      if (!usb2.daisy || usb2.daisy.state === 'Not shared') throw new Error('usbipd bind did not complete. Run as Admin: usbipd bind --busid ' + usb.daisy.busid);
      this.state.device = usb2.daisy;
      usb.daisy = usb2.daisy;
    }
    // ensure wsl running
    await run('wsl.exe', this._wslPrefixArgs().slice(0, -1).concat(['echo ok']), { timeoutMs: 15000 });
    if (usb.daisy.state !== 'Attached') {
      this.log(`Attaching ${usb.daisy.busid} to WSL...`);
      const distroArg = cfg.WSL_DISTRIBUTION ? ` --distribution '${String(cfg.WSL_DISTRIBUTION).replace(/'/g, "''")}'` : '';
      const att = await run('powershell.exe', ['-NoProfile','-Command', `& '${String(usbipd).replace(/'/g, "''")}' attach --wsl${distroArg} --busid ${usb.daisy.busid} 2>&1 | Out-String -Width 300`], { timeoutMs: 30000 });
      this.log((att.stdout||'').trim() || 'attach issued');
      await sleep(3000);
    } else {
      this.log(`USB already attached (${usb.daisy.busid}).`);
    }
  }


  async ensureNetwork() {
    this.state.phase = 'network';
    if (!this.isUsb) { this.log('Non-USB transport: skipping USB network setup.'); return; }
    const hostIp = cfg.USB_HOST_IP || cfg.HOST_IP || '172.16.42.2';
    const cidr = cfg.USB_CIDR || 24;
    // Generic USB gadget network setup: find enx*/usb* interface, assign host IP.
    const script = [
      "IF=$(ip -o link show | awk -F': ' '/enx|usb/{print $2; exit}')",
      'if [ -z "$IF" ]; then echo NO_USB_IF; exit 1; fi',
      'ip link set "$IF" up 2>/dev/null || true',
      'ip addr replace ' + hostIp + '/' + cidr + ' dev "$IF" 2>/dev/null || true',
      'echo "IF=$IF"',
      'ip -br addr show "$IF" 2>/dev/null || true'
    ].join('; ');
    const r = await run('wsl.exe', [...this._wslPrefixArgs(), script], { timeoutMs: 15000 });
    const out = (r.stdout||'').trim();
    if (!r.ok || /NO_USB_IF/.test(out)) throw new Error('WSL USB network interface not found. Is the device attached? ' + out);
    this.log('WSL network: ' + out.split(/\r?\n/)[0]);
  }

  async waitForSsh() {
    this.state.phase = 'ssh';
    const auth = this._resolveAuthMode();
    for (let i=0; i<20; i++) {
      const ok = await this._probeSshOnce(auth);
      if (ok) { this.state.ssh = true; this.log(`SSH reachable (${this.mode} ${cfg.SSH_HOST}:${cfg.SSH_PORT}).`); return; }
      await sleep(2000);
    }
    throw new Error(`SSH not reachable at ${cfg.SSH_HOST}:${cfg.SSH_PORT} after retries.`);
  }

  async _probeSshOnce(authMode) {
    const auth = authMode || this._resolveAuthMode();
    // Prefer Windows OpenSSH for wifi/direct (matches original) but WSL works too. Use WSL for usb for consistency.
    // We'll use WSL ssh for probe in all modes to keep one path (original did that).
    const args = this._sshCommonArgs();
    if (auth === 'key') args.push('-i', cfg.SSH_KEY_PATH, '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes');
    else if (auth === 'password-file') args.push('-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no');
    else if (auth === 'agent') args.push('-o', 'PreferredAuthentications=publickey,keyboard-interactive,password', '-o', 'BatchMode=yes');
    else args.push('-o', 'BatchMode=yes');
    args.push(this._sshTarget(), 'echo PING_OK');

    if (auth === 'password-file') {
      const passWsl = (typeof cfg.toWslPasswordPath === 'function') ? cfg.toWslPasswordPath() : '';
      if (!passWsl) return false;
      const cmd = [
        'umask 077',
        'export SSH_ASKPASS_REQUIRE=force SSH_ASKPASS=/tmp/smcc-askpass.sh DISPLAY=:0',
        "cat > /tmp/smcc-askpass.sh <<'SH'",
        '#!/bin/bash',
        "tr -d '\r\n' < " + shellQuote(passWsl),
        'SH',
        'chmod 700 /tmp/smcc-askpass.sh',
        'setsid -w ssh ' + args.map(shellQuote).join(' ')
      ].join('; ');
      const r = await run('wsl.exe', [...this._wslPrefixArgs(), cmd], { timeoutMs: 12000 });
      return (r.stdout||'').includes('PING_OK');
    }

    // key/agent: run via WSL ssh
    const cmd = 'setsid -w ssh ' + args.map(shellQuote).join(' ');
    const r = await run('wsl.exe', [...this._wslPrefixArgs(), cmd], { timeoutMs: 12000 });
    return (r.stdout||'').includes('PING_OK');
  }

  async ensureTunnel() {
    this.state.phase = 'tunnel';
    if (!cfg.REMOTE_DESKTOP_ENABLED) {
      this.log('Remote desktop is disabled in config; skipping VNC tunnel.');
      this.state.tunnel = false;
      return;
    }
    if (await this.isTunnelAlive()) {
      this.log(`VNC tunnel already listening on localhost:${cfg.LOCAL_VNC_PORT} (RFB OK).`);
      this.state.tunnel = true;
      return;
    }
    if (await this.isTunnelUp()) {
      this.log(`Stale tunnel detected on localhost:${cfg.LOCAL_VNC_PORT} (no RFB). Replacing it...`);
      await this.stopTunnel(true);
      await sleep(500);
    } else {
      const forwarded = await this.ensureLocalForward();
      if (forwarded) { this.state.tunnel = true; return; }
      await this.stopTunnel();
    }
    this.log(`Starting SSH tunnel localhost:${cfg.LOCAL_VNC_PORT} -> ${cfg.SSH_HOST}:${cfg.VNC_REMOTE_HOST}:${cfg.VNC_PORT} (${this.mode}) ...`);

    const auth = this._resolveAuthMode();
    let proc;
    const localSpec = `127.0.0.1:${cfg.LOCAL_VNC_PORT}:${cfg.VNC_REMOTE_HOST}:${cfg.VNC_PORT}`;

    if (this.isUsb) {
      // USB mode: use WSL ssh (original behavior), keeps working with usb gadget networking.
      const args = this._sshCommonArgs();
      args.push('-o', 'ExitOnForwardFailure=yes', '-N', '-L', localSpec);
      if (auth === 'key') args.push('-i', cfg.SSH_KEY_PATH, '-o', 'IdentitiesOnly=yes');
      else if (auth === 'password-file') args.push('-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no');
      args.push(this._sshTarget());
      if (auth === 'password-file') {
        const passWsl = (typeof cfg.toWslPasswordPath === 'function') ? cfg.toWslPasswordPath() : '';
        if (!passWsl) throw new Error('Password file auth selected but no password file is configured.');
        const cmd = [
          'umask 077',
          'export SSH_ASKPASS_REQUIRE=force SSH_ASKPASS=/tmp/smcc-askpass.sh DISPLAY=:0',
          "cat > /tmp/smcc-askpass.sh <<'SH'",
          '#!/bin/bash',
          "tr -d '\r\n' < " + shellQuote(passWsl),
          'SH',
          'chmod 700 /tmp/smcc-askpass.sh',
          'exec setsid -w ssh ' + args.map(shellQuote).join(' ')
        ].join('; ');
        proc = spawn('wsl.exe', [...this._wslPrefixArgs(), cmd], { windowsHide: true, stdio: ['ignore','pipe','pipe'] });
      } else {
        const cmd = 'exec setsid -w ssh ' + args.map(shellQuote).join(' ');
        proc = spawn('wsl.exe', [...this._wslPrefixArgs(), cmd], { windowsHide: true, stdio: ['ignore','pipe','pipe'] });
      }
    } else {
      // wifi/direct: prefer Windows OpenSSH for reliable localhost bind on Windows.
      const args = this._sshCommonArgs();
      args.push('-o', 'ExitOnForwardFailure=yes', '-N', '-L', localSpec);
      if (auth === 'key') args.push('-i', cfg.SSH_KEY_PATH, '-o', 'IdentitiesOnly=yes');
      else if (auth === 'password-file') args.push('-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no');
      args.push(this._sshTarget());
      const sshExe = 'C:\\Windows\\System32\\OpenSSH\\ssh.exe';
      const useWin = fs.existsSync(sshExe);
      if (useWin) {
        const env = auth === 'password-file' ? this._hostSshPasswordEnv() : process.env;
        if (auth === 'password-file' && !cfg.PASSWORD_FILE) throw new Error('Password file auth selected but no password file is configured.');
        proc = spawn(sshExe, args, { windowsHide: true, stdio: ['ignore','pipe','pipe'], env });
      } else {
        // fallback to WSL ssh
        const wslArgs = this._sshCommonArgs();
        wslArgs.push('-o', 'ExitOnForwardFailure=yes', '-N', '-L', localSpec);
        if (auth === 'key') wslArgs.push('-i', cfg.SSH_KEY_PATH, '-o', 'IdentitiesOnly=yes');
        else if (auth === 'password-file') wslArgs.push('-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no');
        wslArgs.push(this._sshTarget());
        if (auth === 'password-file') {
          const passWsl = (typeof cfg.toWslPasswordPath === 'function') ? cfg.toWslPasswordPath() : '';
          if (!passWsl) throw new Error('Password file auth selected but no password file is configured.');
          const cmd = [
            'umask 077',
            'export SSH_ASKPASS_REQUIRE=force SSH_ASKPASS=/tmp/smcc-askpass.sh DISPLAY=:0',
            "cat > /tmp/smcc-askpass.sh <<'SH'",
            '#!/bin/bash',
            "tr -d '\r\n' < " + shellQuote(passWsl),
            'SH',
            'chmod 700 /tmp/smcc-askpass.sh',
            'exec setsid -w ssh ' + wslArgs.map(shellQuote).join(' ')
          ].join('; ');
          proc = spawn('wsl.exe', [...this._wslPrefixArgs(), cmd], { windowsHide: true, stdio: ['ignore','pipe','pipe'] });
        } else {
          proc = spawn('wsl.exe', [...this._wslPrefixArgs(), 'exec setsid -w ssh ' + wslArgs.map(shellQuote).join(' ')], { windowsHide: true, stdio: ['ignore','pipe','pipe'] });
        }
      }
    }

    this.tunnelProc = proc;
    proc.stdout.on('data', d => this.log('[tunnel] ' + String(d).trim()));
    proc.stderr.on('data', d => {
      const s = String(d).trim();
      if (s) this.log('[tunnel] ' + s.replace(/Warning: Permanently added[^\n]*/g,'(host key noted)').slice(0,300));
    });
    proc.on('close', (code) => {
      if (this.tunnelProc === proc) { this.tunnelProc = null; this.state.tunnel = false; this.log(`Tunnel process exited (code ${code}).`); }
    });
    for (let i=0; i<10; i++) {
      await sleep(1500);
      if (await this.isTunnelUp()) { this.state.tunnel = true; this.log(`VNC tunnel is up on localhost:${cfg.LOCAL_VNC_PORT}.`); return; }
    }
    throw new Error(`Tunnel did not come up on localhost:${cfg.LOCAL_VNC_PORT}.`);
  }

  async getWslIp() {
    const r = await run('wsl.exe', ['-u', cfg.WSL_USER || 'root','-e','bash','-lc',"hostname -I | awk '{for(i=1;i<=NF;i++) if($i ~ /^172\./){print $i; exit}}'"], { timeoutMs: 8000 });
    const ip = (r.stdout || '').trim().split(/\s+/)[0];
    return /^\d+\.\d+\.\d+\.\d+$/.test(ip) ? ip : null;
  }

  async isRfbAlive(host, port) {
    return new Promise((resolve) => {
      const s = net.connect(port, host);
      let buf = '';
      s.setTimeout(2000);
      s.on('data', d => { buf += d.toString('utf8'); if (buf.includes('RFB')) { try{s.destroy();}catch{} resolve(true); } });
      s.on('timeout', () => { try{s.destroy();}catch{} resolve(false); });
      s.on('error', () => resolve(false));
      s.on('close', () => { if (!buf.includes('RFB')) resolve(false); });
    });
  }

  async ensureLocalForward() {
    if (await this.isTunnelAlive()) return true;
    if (await this.isTunnelUp()) return false;
    const wslIp = await this.getWslIp();
    if (!wslIp) return false;
    const wslAlive = await this.isRfbAlive(wslIp, cfg.LOCAL_VNC_PORT);
    if (!wslAlive) return false;
    this.log(`WSL tunnel is alive at ${wslIp}:${cfg.LOCAL_VNC_PORT} but not on Windows localhost; starting local forward...`);
    await this.stopLocalForward();
    const script = path.join(cfg.BASE_DIR, '_portproxy_5901.js');
    // self-heal a generic proxy script (named for compat; works for configured port)
    try {
      if (!fs.existsSync(script)) {
        fs.writeFileSync(script, [
          "const net = require('net');",
          "const args = process.argv.slice(2);",
          "const getArg = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 && args[i+1] ? args[i+1] : def; };",
          "const TARGET_HOST = getArg('target-host', process.env.TARGET_HOST || '127.0.0.1');",
          "const TARGET_PORT = Number(getArg('target-port', process.env.TARGET_PORT || 5901));",
          "const LISTEN_PORT = Number(getArg('listen-port', process.env.LISTEN_PORT || 5901));",
          "const server = net.createServer((client) => {",
          "  const remote = net.connect(TARGET_PORT, TARGET_HOST);",
          "  client.pipe(remote); remote.pipe(client);",
          "  const cleanup = () => { try{client.destroy();}catch{} try{remote.destroy();}catch{} };",
          "  client.on('error', cleanup); remote.on('error', cleanup);",
          "  client.on('close', cleanup); remote.on('close', cleanup);",
          "});",
          "server.on('error', (e) => { console.error('proxy error', e.message); process.exit(1); });",
          "server.listen(LISTEN_PORT, '127.0.0.1', () => console.log('proxy up ' + LISTEN_PORT + ' -> ' + TARGET_HOST + ':' + TARGET_PORT));",
          ""
        ].join('\n'), 'utf8');
      }
    } catch {}
    const proc = spawn(process.execPath, [script, '--target-host', wslIp, '--target-port', String(cfg.LOCAL_VNC_PORT), '--listen-port', String(cfg.LOCAL_VNC_PORT)], {
      windowsHide: true,
      stdio: ['ignore','pipe','pipe'],
      env: { ...process.env, TARGET_HOST: wslIp, TARGET_PORT: String(cfg.LOCAL_VNC_PORT), LISTEN_PORT: String(cfg.LOCAL_VNC_PORT) }
    });
    this.localForwardProc = proc;
    proc.stdout.on('data', d => this.log('[local-forward] ' + String(d).trim()));
    proc.stderr.on('data', d => this.log('[local-forward] ' + String(d).trim(), 'warn'));
    proc.on('close', (code) => { if (this.localForwardProc === proc) { this.localForwardProc = null; this.log(`Local forward exited (code ${code}).`); } });
    for (let i=0; i<10; i++) {
      await sleep(500);
      if (await this.isTunnelAlive()) { this.log(`Local forward is up on localhost:${cfg.LOCAL_VNC_PORT}.`); return true; }
    }
    this.log('Local forward did not become ready.', 'warn');
    return false;
  }

  async stopLocalForward() {
    if (this.localForwardProc) {
      const p = this.localForwardProc; this.localForwardProc = null;
      try { p.kill(); } catch {}
    }
    try {
      await run('powershell.exe', ['-NoProfile','-Command',
        "$procs = Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match '_portproxy_5901\\.js' }; foreach($p in $procs){ Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }"
      ], { timeoutMs: 10000 });
    } catch {}
  }

  async isTunnelUp() {
    const r = await run('powershell.exe', ['-NoProfile','-Command',`(Test-NetConnection -ComputerName 127.0.0.1 -Port ${cfg.LOCAL_VNC_PORT} -WarningAction SilentlyContinue -InformationLevel Quiet)`], { timeoutMs: 10000 });
    return (r.stdout||'').trim().toLowerCase() === 'true';
  }

  async isTunnelAlive() {
    if (!await this.isTunnelUp()) return false;
    return this.isRfbAlive('127.0.0.1', cfg.LOCAL_VNC_PORT);
  }

  async stopTunnel(force = false) {
    const port = cfg.LOCAL_VNC_PORT;
    if (this.tunnelProc) {
      const p = this.tunnelProc; this.tunnelProc = null;
      try { p.kill(); } catch {}
      // scoped to our exact local forward port
      await run('wsl.exe', [...this._wslPrefixArgs(), `pkill -f 'ssh .* -L .*:${port}:.*' 2>/dev/null || true`], { timeoutMs: 8000 });
    } else if (force) {
      this.log(`Stopping stale tunnel on local port ${port} (scoped pattern)...`);
      await run('wsl.exe', [...this._wslPrefixArgs(), `pkill -f 'ssh .* -L .*:${port}:.*' 2>/dev/null || true`], { timeoutMs: 8000 });
      await run('powershell.exe', ['-NoProfile','-Command', `$p = (Get-NetTCPConnection -LocalPort ${port} -LocalAddress 127.0.0.1 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess); if($p){ Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }`], { timeoutMs: 10000 });
    } else {
      this.log('No app-owned tunnel process to stop (leaving any existing tunnel intact).');
    }
    this.state.tunnel = false;
  }

  async connect() {
    if (this.connecting) throw new Error('Connection already in progress');
    const v = cfg.validation;
    if (v && !v.ok) throw new Error('Configuration invalid: ' + v.errors.join('; '));
    this.connecting = true;
    this.state.error = null;
    try {
      if (this.isUsb) {
        await this.ensureAttached();
        this.notifyPhase();
        await this.ensureNetwork();
        this.notifyPhase();
      } else {
        this.log(`${this.mode} mode: connecting to ${cfg.SSH_HOST} (no USB/usbipd).`);
        this.state.device = { busid: this.mode, vidpid: this.mode, state: this.mode };
        this.state.phase = 'network';
        this.notifyPhase();
      }
      await this.waitForSsh();
      this.notifyPhase();
      await this.ensureTunnel();
      this.notifyPhase();
      this.state.connected = !!this.state.ssh && (cfg.REMOTE_DESKTOP_ENABLED ? !!this.state.tunnel : true);
      this.state.phase = 'connected';
      this.log('Connected.');
      return this.status();
    } catch (e) {
      this.state.connected = false;
      this.state.phase = 'error';
      this.state.error = e.message;
      this.log('Connect error: ' + e.message);
      this.notifyPhase();
      throw e;
    } finally {
      this.connecting = false;
    }
  }

  async disconnect() {
    this.state.phase = 'disconnecting';
    await this.stopLocalForward();
    await this.stopTunnel();
    this.state.connected = false;
    this.state.ssh = false;
    this.state.tunnel = false;
    this.state.phase = 'idle';
    this.notifyPhase();
    this.log('Disconnected (tunnel stopped; device services untouched).');
    return this.status();
  }

  async isPortUp(port) {
    return new Promise((resolve) => {
      const s = net.connect(port, '127.0.0.1');
      s.setTimeout(1000);
      s.once('connect', () => { s.destroy(); resolve(true); });
      s.once('timeout', () => { s.destroy(); resolve(false); });
      s.once('error', () => resolve(false));
    });
  }

  async quickStatus() {
    let usb = { ok: true, daisy: null, raw: '' };
    if (this.isUsb) {
      usb = await this.listUsbSafe();
      this.state.device = usb.daisy;
    } else {
      this.state.device = { busid: this.mode, vidpid: this.mode, state: this.mode };
    }
    let tunnel = cfg.REMOTE_DESKTOP_ENABLED ? await this.isTunnelUp() : false;
    let bridge = false;
    try { bridge = await this.isPortUp(cfg.BRIDGE_PORT); } catch {}
    let ssh = false;
    if (!this.isUsb || (usb.daisy && usb.daisy.state === 'Attached')) {
      ssh = await this._probeSshOnce();
    }
    if (cfg.REMOTE_DESKTOP_ENABLED && !tunnel && ssh) {
      const forwarded = await this.ensureLocalForward();
      if (forwarded) tunnel = await this.isTunnelUp();
    }
    this.state.ssh = ssh;
    this.state.tunnel = tunnel;
    this.state.bridge = bridge;
    this.state.connected = !!ssh && (cfg.REMOTE_DESKTOP_ENABLED ? !!tunnel : true);
    if (this.state.connected) this.state.error = null;
    if (!this.connecting) this.state.phase = this.state.connected ? 'connected' : 'idle';
    return { ...this.status(), usb };
  }
}

module.exports = { ConnectionManager };
