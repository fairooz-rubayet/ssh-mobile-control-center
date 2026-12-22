const path = require('path');
const fs = require('fs');

const BASE = path.resolve(__dirname, '..', '..', '..');

function readJson(file) {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  return null;
}

function pick(obj, keys) {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  }
  return undefined;
}

function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

function toWslPath(winPath) {
  const s = toPosix(winPath);
  const m = s.match(/^([A-Za-z]):\/(.*)$/);
  if (!m) return s;
  return `/mnt/${m[1].toLowerCase()}/${m[2]}`;
}

function resolvePathMaybe(v, baseDir) {
  if (!v || typeof v !== 'string') return v;
  if (v.startsWith('~/') || v.startsWith('~\\')) {
    const home = process.env.USERPROFILE || process.env.HOME || '';
    return path.resolve(home, v.slice(2));
  }
  if (path.isAbsolute(v)) return v;
  return path.resolve(baseDir, v);
}

function normalize(rawInput) {
  const raw = rawInput && typeof rawInput === 'object' ? rawInput : {};
  // Backward compat: legacy connection.json {mode, phoneIp, hostIp}
  const legacyMode = pick(raw, ['mode', 'transport']);
  const legacyPhoneIp = pick(raw, ['phoneIp', 'host']);
  const legacyHostIp = pick(raw, ['hostIp']);

  const device = raw.device && typeof raw.device === 'object' ? raw.device : {};
  const ssh = raw.ssh && typeof raw.ssh === 'object' ? raw.ssh : {};
  const rd = raw.remoteDesktop && typeof raw.remoteDesktop === 'object' ? raw.remoteDesktop : {};
  const usb = raw.usb && typeof raw.usb === 'object' ? raw.usb : {};
  const usbNet = usb.network && typeof usb.network === 'object' ? usb.network : {};
  const mon = raw.monitoring && typeof raw.monitoring === 'object' ? raw.monitoring : {};
  const app = raw.app && typeof raw.app === 'object' ? raw.app : {};

  const transport = String(pick(device, ['transport']) || legacyMode || process.env.SMCC_TRANSPORT || process.env.DAISY_MODE || 'usb-wsl').toLowerCase();
  const mode = transport === 'usb' ? 'usb-wsl' : transport; // alias
  const profile = String(pick(device, ['profile']) || (mode === 'usb-wsl' ? 'daisy-postmarketos' : 'generic-linux'));

  const phoneIp = String(
    pick(ssh, ['host']) || legacyPhoneIp || process.env.SMCC_SSH_HOST || process.env.DAISY_PHONE_IP || (mode === 'usb-wsl' ? '172.16.42.1' : '')
  ).trim();
  const hostIp = String(pick(usbNet, ['hostIp']) || legacyHostIp || process.env.SMCC_USB_HOST_IP || '172.16.42.2').trim();
  const sshPort = Number(pick(ssh, ['port']) || 22) || 22;
  const sshUser = String(pick(ssh, ['user']) || process.env.SMCC_SSH_USER || 'user').trim();

  const authMode = String(pick(ssh, ['authMode', 'auth']) || process.env.SMCC_AUTH_MODE || 'auto').toLowerCase();
  const passwordFile = resolvePathMaybe(
    pick(ssh, ['passwordFile']) || process.env.SMCC_PASSWORD_FILE || (fs.existsSync(path.join(BASE, '.device-password.txt')) ? path.join(BASE, '.device-password.txt') : ''),
    BASE
  );
  const keyPath = resolvePathMaybe(pick(ssh, ['keyPath']) || process.env.SMCC_KEY_PATH || '', BASE);
  // Default: verify host keys (known_hosts). Explicit false opts into
  // StrictHostKeyChecking=no + UserKnownHostsFile=/dev/null, intended
  // only for first pairing with your own device on a trusted link.
  const strictHostKeyCheckingRaw = pick(ssh, ['strictHostKeyChecking']);
  const strictHostKeyChecking = strictHostKeyCheckingRaw === undefined ? true : !!strictHostKeyCheckingRaw;

  const rdEnabled = pick(rd, ['enabled']) !== undefined ? !!rd.enabled : true;
  const rdType = String(pick(rd, ['type', 'protocol']) || 'vnc').toLowerCase();
  const vncPort = Number(pick(rd, ['remotePort']) || pick(rd, ['vncPort']) || 5901) || 5901;
  const localVncPort = Number(pick(rd, ['localPort']) || pick(raw, ['localVncPort']) || 5901) || 5901;
  const bridgePort = Number(pick(rd, ['webPort']) || pick(rd, ['bridgePort']) || pick(raw, ['bridgePort']) || 6080) || 6080;
  const remoteHost = String(pick(rd, ['remoteHost']) || '127.0.0.1');

  const pollMs = Math.max(500, Number(pick(mon, ['pollMs']) || pick(raw, ['pollMs']) || 2500) || 2500);
  const services = Array.isArray(mon.services) && mon.services.length
    ? mon.services.map(String)
    : ['sshd', 'phosh-headless', 'wayvnc', 'NetworkManager', 'pipewire'];

  const appPort = Number(pick(app, ['port']) || pick(raw, ['appPort']) || 8765) || 8765;

  // USB/WSL settings
  const usbipdPath = String(pick(usb, ['usbipdPath']) || process.env.SMCC_USBIPD_PATH || 'C:\\Program Files\\usbipd-win\\usbipd.exe');
  const expectedVidPid = String(pick(usb, ['expectedVidPid']) || process.env.SMCC_USB_VID_PID || '18d1:d001').toLowerCase();
  const fastbootVidPid = String(pick(usb, ['fastbootVidPid']) || process.env.SMCC_FASTBOOT_VID_PID || '18d1:d00d').toLowerCase();
  const wslDistribution = pick(usb, ['wslDistribution', 'wslDistro']) || process.env.SMCC_WSL_DISTRO || null;
  const wslUser = String(pick(usb, ['wslUser']) || process.env.SMCC_WSL_USER || 'root');
  const usbCidr = Number(pick(usbNet, ['cidr']) || 24) || 24;

  const wslBase = toWslPath(BASE);
  const cfg = {
    BASE_DIR: BASE,
    WSL_BASE: wslBase,
    CONFIG_FILE_USED: null,

    // device / transport
    DEVICE_NAME: String(pick(device, ['name']) || (profile === 'daisy-postmarketos' ? 'Xiaomi Mi A2 Lite (daisy)' : 'Mobile Linux Device')),
    PROFILE: profile,
    MODE: mode === 'wifi' ? 'wifi' : (mode === 'direct' || mode === 'ssh' ? 'direct' : 'usb-wsl'), // usb-wsl | wifi | direct
    TRANSPORT: mode === 'wifi' ? 'wifi' : (mode === 'direct' || mode === 'ssh' ? 'direct' : 'usb-wsl'),

    // ssh
    PHONE_IP: phoneIp,
    HOST_IP: hostIp,
    SSH_HOST: phoneIp,
    SSH_PORT: sshPort,
    SSH_USER: sshUser,
    SSH_AUTH_MODE: authMode, // auto | agent | key | password-file | password
    PASSWORD_FILE: passwordFile || '',
    SSH_KEY_PATH: keyPath || '',
    SSH_STRICT_HOST_KEY_CHECKING: strictHostKeyChecking,
    SSH_EXTRA_ARGS: Array.isArray(ssh.extraArgs) ? ssh.extraArgs.map(String) : [],

    // remote desktop
    REMOTE_DESKTOP_ENABLED: rdEnabled && rdType === 'vnc',
    REMOTE_DESKTOP_TYPE: rdType,
    VNC_REMOTE_HOST: remoteHost,
    VNC_PORT: vncPort,
    LOCAL_VNC_PORT: localVncPort,
    BRIDGE_HOST: '127.0.0.1',
    BRIDGE_PORT: bridgePort,

    // app
    APP_PORT: appPort,
    POLL_MS: pollMs,
    CMD_TIMEOUT_MS: 12000,
    CONNECT_TIMEOUT_MS: 60000,
    MONITOR_SERVICES: services,

    // usb/wsl
    USBIPD_PATH: usbipdPath,
    USB_EXPECTED_VID_PID: expectedVidPid,
    USB_FASTBOOT_VID_PID: fastbootVidPid,
    WSL_DISTRIBUTION: wslDistribution,
    WSL_USER: wslUser,
    USB_HOST_IP: hostIp,
    USB_PHONE_IP: phoneIp || '172.16.42.1',
    USB_CIDR: usbCidr,

    // scripts (resolved relative to base; kept for compat)
    LAUNCHER_PS1: path.join(BASE, 'start-daisy-desktop.ps1'),
    CONNECT_PS1: path.join(BASE, 'connect-daisy.ps1'),
    NET_SCRIPT: wslBase + '/scripts/_launcher_net.sh',
    PING_SCRIPT: wslBase + '/scripts/_launcher_ping.sh',
    TUNNEL_SCRIPT: wslBase + '/scripts/_launcher_tunnel.sh',
    PING_WIFI_SCRIPT: wslBase + '/scripts/_launcher_ping_wifi.sh',
    TUNNEL_WIFI_SCRIPT: wslBase + '/scripts/_launcher_tunnel_wifi.sh',
    ASKPASS_WIN: path.join(BASE, 'scripts', '_askpass.cmd'),
    ASKPASS_SH: wslBase + '/scripts/_askpass.sh',
  };

  return cfg;
}

function validate(cfg) {
  const errors = [];
  const transport = cfg.TRANSPORT;
  if (!['usb-wsl', 'wifi', 'direct'].includes(transport)) errors.push(`Unsupported transport: ${transport}`);
  if (!cfg.SSH_HOST) errors.push('SSH host is required (device/ssh.host or phoneIp).');
  if (!Number.isInteger(cfg.SSH_PORT) || cfg.SSH_PORT < 1 || cfg.SSH_PORT > 65535) errors.push('SSH port must be a valid TCP port.');
  if (!cfg.SSH_USER) errors.push('SSH user is required.');
  if (!['auto', 'agent', 'key', 'password-file', 'password'].includes(cfg.SSH_AUTH_MODE)) errors.push(`Unsupported ssh.authMode: ${cfg.SSH_AUTH_MODE}`);
  if (cfg.SSH_AUTH_MODE === 'key' && !cfg.SSH_KEY_PATH) errors.push('ssh.keyPath is required when ssh.authMode is "key".');
  if (cfg.SSH_AUTH_MODE === 'password-file' && !cfg.PASSWORD_FILE) errors.push('ssh.passwordFile is required when ssh.authMode is "password-file".');
  if (cfg.SSH_AUTH_MODE === 'key' && cfg.SSH_KEY_PATH && !fs.existsSync(cfg.SSH_KEY_PATH)) errors.push(`SSH key not found: ${cfg.SSH_KEY_PATH}`);
  if (cfg.SSH_AUTH_MODE === 'password-file' && cfg.PASSWORD_FILE && !fs.existsSync(cfg.PASSWORD_FILE)) errors.push(`Password file not found: ${cfg.PASSWORD_FILE}`);
  if (cfg.REMOTE_DESKTOP_ENABLED) {
    if (cfg.REMOTE_DESKTOP_TYPE !== 'vnc') errors.push(`Unsupported remote desktop type: ${cfg.REMOTE_DESKTOP_TYPE}`);
    for (const [name, v] of [['remoteDesktop.remotePort', cfg.VNC_PORT], ['remoteDesktop.localPort', cfg.LOCAL_VNC_PORT], ['remoteDesktop.webPort', cfg.BRIDGE_PORT], ['app.port', cfg.APP_PORT]]) {
      if (!Number.isInteger(v) || v < 1 || v > 65535) errors.push(`${name} must be a valid TCP port.`);
    }
  }
  if (transport === 'usb-wsl') {
    if (!cfg.USB_HOST_IP) errors.push('USB host IP is required for usb-wsl transport.');
    if (!cfg.USB_PHONE_IP) errors.push('USB phone IP is required for usb-wsl transport.');
  }
  return { ok: errors.length === 0, errors };
}

function loadConfig() {
  // Prefer config.json, fall back to legacy connection.json
  const configPath = path.join(BASE, 'config.json');
  const legacyPath = path.join(BASE, 'connection.json');
  let raw = readJson(configPath);
  let used = raw ? configPath : null;
  if (!raw) { raw = readJson(legacyPath); used = raw ? legacyPath : null; }
  if (!raw) raw = {};

  const cfg = normalize(raw);
  cfg.CONFIG_FILE_USED = used;
  cfg.CONFIG_PATH = configPath;
  cfg.LEGACY_CONFIG_PATH = legacyPath;
  cfg.validation = validate(cfg);
  cfg.toWslPasswordPath = function toWslPasswordPath() {
    if (!cfg.PASSWORD_FILE) return '';
    return toWslPath(cfg.PASSWORD_FILE);
  };
  cfg.toPublicSummary = function toPublicSummary() {
    return {
      deviceName: cfg.DEVICE_NAME,
      profile: cfg.PROFILE,
      transport: cfg.TRANSPORT,
      mode: cfg.TRANSPORT,
      sshHost: cfg.SSH_HOST,
      sshPort: cfg.SSH_PORT,
      sshUser: cfg.SSH_USER,
      sshAuthMode: cfg.SSH_AUTH_MODE,
      // legacy aliases used by renderer
      phoneIp: cfg.SSH_HOST,
      hostIp: cfg.USB_HOST_IP || cfg.HOST_IP,
      vncPort: cfg.LOCAL_VNC_PORT,
      remoteDesktopEnabled: cfg.REMOTE_DESKTOP_ENABLED,
      remoteDesktopType: cfg.REMOTE_DESKTOP_TYPE,
      localVncPort: cfg.LOCAL_VNC_PORT,
      remoteVncPort: cfg.VNC_PORT,
      bridgePort: cfg.BRIDGE_PORT,
      bridgeUrl: `ws://${cfg.BRIDGE_HOST}:${cfg.BRIDGE_PORT}`,
      appPort: cfg.APP_PORT,
      pollMs: cfg.POLL_MS,
      services: cfg.MONITOR_SERVICES,
      usb: cfg.TRANSPORT === 'usb-wsl' ? { hostIp: cfg.USB_HOST_IP, phoneIp: cfg.USB_PHONE_IP, expectedVidPid: cfg.USB_EXPECTED_VID_PID } : null,
      configFileUsed: cfg.CONFIG_FILE_USED ? path.basename(cfg.CONFIG_FILE_USED) : null
    };
  };
  return cfg;
}

const cfg = loadConfig();
module.exports = cfg;
module.exports.loadConfig = loadConfig;
module.exports.validate = validate;
module.exports.normalize = normalize;
module.exports.toWslPath = toWslPath;
module.exports.resolvePathMaybe = resolvePathMaybe;
