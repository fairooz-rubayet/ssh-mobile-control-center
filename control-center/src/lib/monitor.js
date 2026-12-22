const { run } = require('./exec');
const cfg = require('./config');
const { makeAskpassScripts, shQuote } = require('./auth');

function buildRemoteScript() {
  const services = (cfg.MONITOR_SERVICES && cfg.MONITOR_SERVICES.length ? cfg.MONITOR_SERVICES : ['sshd']).join(' ');
  return `
set +e
echo "###HOST###"; hostname 2>/dev/null
echo "###UNAME###"; uname -a 2>/dev/null
echo "###OS###"; (cat /etc/os-release 2>/dev/null | grep -E '^(PRETTY_NAME|NAME|VERSION_ID)=' | head -5)
echo "###UPTIME###"; uptime 2>/dev/null
echo "###LOAD###"; cat /proc/loadavg 2>/dev/null
echo "###CPU###"; grep -m1 'model name' /proc/cpuinfo 2>/dev/null; echo "CORES=$(nproc 2>/dev/null)"
echo "###STAT###"; head -n 9 /proc/stat 2>/dev/null
echo "###MEM###"; cat /proc/meminfo 2>/dev/null | grep -E '^(MemTotal|MemAvailable|MemFree|Buffers|Cached|SwapTotal|SwapFree):' 
echo "###DISK###"; df -P / 2>/dev/null | tail -1
echo "###THERMAL###"; for z in /sys/class/thermal/thermal_zone*/temp; do n=$(basename $(dirname $z)); t=$(cat $(dirname $z)/type 2>/dev/null); v=$(cat $z 2>/dev/null); echo "$n|$t|$v"; done 2>/dev/null | head -20
echo "###BATTERY###"; for b in /sys/class/power_supply/*; do [ -d "$b" ] || continue; echo "NAME=$(basename $b)"; for k in type status capacity voltage_now current_now temp present health; do [ -f "$b/$k" ] && echo "$k=$(cat $b/$k 2>/dev/null)"; done; echo "---"; done 2>/dev/null | head -60
echo "###NET###"; ip -br addr 2>/dev/null | head -10
echo "###SERVICES###"; for s in ${services}; do st=$(systemctl is-active $s 2>/dev/null || true); if [ -z "$st" ] || [ "$st" = "unknown" ] || [ "$st" = "inactive" ]; then ust=$(systemctl --user is-active $s 2>/dev/null || true); if [ -n "$ust" ] && [ "$ust" != "unknown" ]; then st=$ust; fi; fi; [ -z "$st" ] && st=unknown; printf "%s=%s\\n" "$s" "$st"; done
echo "###WIFI###"; (nmcli -t -f WIFI g 2>/dev/null || echo "unknown")
echo "###TIME###"; date -Iseconds 2>/dev/null
echo "###END###"
`.trim();
}

function parseSections(text) {
  const sections = {};
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^###([A-Z_]+)###$/);
    if (m) { cur = m[1]; sections[cur] = []; continue; }
    if (cur) sections[cur].push(line);
  }
  for (const k of Object.keys(sections)) sections[k] = sections[k].join('\n').trim();
  return sections;
}

function parseMem(s) {
  const get = (k) => { const m = s.match(new RegExp('^'+k+':\\s+(\\d+)\\s+kB','m')); return m ? parseInt(m[1],10)*1024 : null; };
  const total = get('MemTotal');
  const avail = get('MemAvailable');
  const free = get('MemFree');
  const swapTotal = get('SwapTotal');
  const swapFree = get('SwapFree');
  const used = (total!=null && avail!=null) ? (total - avail) : null;
  return { total, available: avail, free, used, usedPct: (total&&used!=null)? +(used/total*100).toFixed(1):null, swapTotal, swapFree };
}

function parseDisk(s) {
  // Filesystem 1024-blocks Used Available Capacity Mounted on
  const line = s.split(/\r?\n/).find(l => l.trim().length);
  if (!line) return null;
  const p = line.trim().split(/\s+/);
  if (p.length < 6) return null;
  const total = parseInt(p[1],10)*1024;
  const used = parseInt(p[2],10)*1024;
  const avail = parseInt(p[3],10)*1024;
  const pct = parseFloat(String(p[4]).replace('%',''));
  return { total, used, available: avail, usedPct: isFinite(pct)?pct:null, mount: p[5] };
}

function parseCpuStat(statText) {
  const lines = statText.split(/\r?\n/).filter(Boolean);
  const parse = (line) => {
    const p = line.trim().split(/\s+/);
    if (!/^cpu\d*/.test(p[0])) return null;
    const nums = p.slice(1).map(n => parseInt(n,10)||0);
    const [user=0,nice=0,system=0,idle=0,iowait=0,irq=0,softirq=0,steal=0]=nums;
    const idleAll = idle + iowait;
    const total = user+nice+system+idle+iowait+irq+softirq+steal;
    return { name:p[0], idle: idleAll, total };
  };
  const out = {};
  for (const l of lines) { const r=parse(l); if(r) out[r.name]=r; }
  return out;
}

function calcCpuUsage(prev, cur) {
  if (!prev || !cur) return null;
  const res = {};
  for (const k of Object.keys(cur)) {
    if (!prev[k]) continue;
    const dt = cur[k].total - prev[k].total;
    const di = cur[k].idle - prev[k].idle;
    const pct = dt > 0 ? +((1 - di/dt)*100).toFixed(1) : 0;
    res[k] = Math.max(0, Math.min(100, pct));
  }
  return res;
}

function parseThermals(s) {
  const out = [];
  for (const line of s.split(/\r?\n/)) {
    if (!line.includes('|')) continue;
    const [zone,type,val] = line.split('|');
    const mC = parseInt(val,10);
    if (!isFinite(mC)) continue;
    out.push({ zone, type: type||zone, c: +(mC/1000).toFixed(1) });
  }
  return out;
}

function parseBattery(s) {
  const blocks = s.split(/\n---\n/).map(b=>b.trim()).filter(Boolean);
  const res = [];
  for (const b of blocks) {
    const obj = {};
    for (const line of b.split(/\r?\n/)) {
      const m = line.match(/^([^=]+)=(.*)$/); if (m) obj[m[1]] = m[2];
    }
    if (Object.keys(obj).length) res.push({
      name: obj.NAME||'battery',
      type: obj.type||'',
      status: obj.status||'unknown',
      capacity: obj.capacity!=null?parseInt(obj.capacity,10):null,
      voltage_uV: obj.voltage_now!=null?parseInt(obj.voltage_now,10):null,
      current_uA: obj.current_now!=null?parseInt(obj.current_now,10):null,
      temp: obj.temp!=null?(parseInt(obj.temp,10)/10):null,
      present: obj.present,
      health: obj.health||''
    });
  }
  return res;
}

function parseServices(s) {
  const out = {};
  for (const line of s.split(/\r?\n/)) {
    const m = line.match(/^([^=]+)=(.*)$/); if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

function parseOs(s) {
  const obj = {};
  for (const line of s.split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/); if (m) obj[m[1]] = m[2].replace(/^"|"$/g,'');
  }
  return obj;
}

class Monitor {
  constructor(logger) {
    this.log = logger || (()=>{});
    this.prevStat = null;
    this.lastGood = null;
    this.lastError = null;
  }

  _resolveAuthMode() {
    const mode = cfg.SSH_AUTH_MODE;
    if (mode && mode !== 'auto') return mode;
    if (cfg.SSH_KEY_PATH && require('fs').existsSync(cfg.SSH_KEY_PATH)) return 'key';
    if (cfg.PASSWORD_FILE && require('fs').existsSync(cfg.PASSWORD_FILE)) return 'password-file';
    return 'agent';
  }

  _buildSshArgs(extra = []) {
    const args = [];
    const auth = this._resolveAuthMode();
    args.push('-o', 'ConnectTimeout=8');
    args.push('-o', 'BatchMode=no');
    if (!cfg.SSH_STRICT_HOST_KEY_CHECKING) {
      args.push('-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null');
    }
    if (auth === 'key') {
      args.push('-i', cfg.SSH_KEY_PATH, '-o', 'IdentitiesOnly=yes');
    } else if (auth === 'password-file') {
      args.push('-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no');
    } else if (auth === 'agent') {
      args.push('-o', 'PreferredAuthentications=publickey,keyboard-interactive,password');
    }
    if (cfg.SSH_PORT && cfg.SSH_PORT !== 22) args.push('-p', String(cfg.SSH_PORT));
    for (const a of (cfg.SSH_EXTRA_ARGS || [])) args.push(a);
    for (const a of extra) args.push(a);
    args.push(`${cfg.SSH_USER}@${cfg.SSH_HOST}`);
    return { args, auth };
  }

  async poll() {
    const remoteScript = buildRemoteScript();
    const { args, auth } = this._buildSshArgs(['bash -s']);
    const sshTargetArgs = args.map(a => shQuote(a)).join(' ');

    let askpass = null;
    let cmd;
    if (auth === 'password-file') {
      if (!cfg.PASSWORD_FILE) {
        return { ok: false, error: 'Password file auth selected but no password file is configured.', ts: Date.now(), stale: this.lastGood };
      }
      try {
        askpass = makeAskpassScripts(cfg.PASSWORD_FILE);
      } catch (e) {
        return { ok: false, error: 'Password-file auth unavailable: ' + (e.message || e), ts: Date.now(), stale: this.lastGood };
      }
      // Askpass script is a protected temp file (random name). It reads the password file;
      // the password value and password-file path are not passed as process arguments.
      cmd = [
        'set -e',
        `export SSH_ASKPASS_REQUIRE=force SSH_ASKPASS=${shQuote(askpass.shPathWsl)} DISPLAY=:0`,
        `setsid -w ssh ${sshTargetArgs} <<'REMOTE'`,
        remoteScript,
        'REMOTE'
      ].join('\n');
    } else {
      // key/agent: no askpass needed
      cmd = [
        `setsid -w ssh ${sshTargetArgs} <<'REMOTE'`,
        remoteScript,
        'REMOTE'
      ].join('\n');
    }

    let r;
    try {
      r = await run('wsl.exe', ['-u', cfg.WSL_USER || 'root', '-e', 'bash', '-lc', cmd], { timeoutMs: cfg.CMD_TIMEOUT_MS });
    } finally {
      if (askpass) askpass.cleanup();
    }
    if (!r.ok) {
      const msg = (r.timedOut ? 'SSH/monitor timeout' : 'SSH/monitor failed') + (r.stderr ? `: ${sanitizeErr(r.stderr)}` : '');
      this.lastError = msg;
      return { ok: false, error: msg, ts: Date.now(), stale: this.lastGood };
    }
    const sec = parseSections(r.stdout);
    if (!sec.HOST && !sec.UNAME) {
      this.lastError = 'Empty/invalid monitor payload';
      return { ok: false, error: this.lastError, ts: Date.now(), stale: this.lastGood };
    }
    const stat = parseCpuStat(sec.STAT||'');
    const cpuUsage = calcCpuUsage(this.prevStat, stat);
    this.prevStat = stat;
    const os = parseOs(sec.OS||'');
    const uname = (sec.UNAME||'').trim();
    const loadParts = (sec.LOAD||'').trim().split(/\s+/);
    const mem = parseMem(sec.MEM||'');
    const disk = parseDisk(sec.DISK||'');
    const thermals = parseThermals(sec.THERMAL||'');
    const batteries = parseBattery(sec.BATTERY||'');
    const services = parseServices(sec.SERVICES||'');
    const netLines = (sec.NET||'').split(/\r?\n/).filter(Boolean).map(l=>{const p=l.trim().split(/\s+/); return {iface:p[0],state:p[1],addr:p.slice(2).join(' ')};});
    const cpuModel = ((sec.CPU||'').match(/model name\s*:\s*(.+)/) || [,''])[1].trim() || (uname.includes('aarch64') ? 'ARM (aarch64)' : 'Unknown CPU');
    const cores = parseInt(((sec.CPU||'').match(/CORES=(\d+)/)||[,'0'])[1],10) || (cpuUsage ? Object.keys(cpuUsage).filter(k=>/^cpu\d+$/.test(k)).length : 0) || null;
    const data = {
      ok: true,
      ts: Date.now(),
      hostname: (sec.HOST||'').trim(),
      uname,
      os,
      uptime: (sec.UPTIME||'').trim(),
      load: { l1: parseFloat(loadParts[0])||0, l5: parseFloat(loadParts[1])||0, l15: parseFloat(loadParts[2])||0 },
      cpu: { model: cpuModel, cores, usage: cpuUsage },
      memory: mem,
      disk,
      thermals,
      batteries,
      services,
      network: { interfaces: netLines, wifi: (sec.WIFI||'').trim() },
      phoneTime: (sec.TIME||'').trim()
    };
    this.lastGood = data;
    this.lastError = null;
    return data;
  }
}

function sanitizeErr(s) {
  // Never leak password file contents; also trim noisy host key warnings
  return String(s)
    .replace(/Warning: Permanently added[^\n]*\n?/g, '')
    .replace(/^[\s\S]*?password[^\n]*$/gim, '[redacted]')
    .slice(0, 500).trim();
}

module.exports = { Monitor, sanitizeErr };
