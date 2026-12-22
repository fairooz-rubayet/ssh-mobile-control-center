import RFBModule from './novnc/lib/rfb.bundle.js';
const RFB = (typeof RFBModule === 'function') ? RFBModule
  : (RFBModule && typeof RFBModule.default === 'function') ? RFBModule.default
  : (RFBModule && typeof RFBModule.RFB === 'function') ? RFBModule.RFB
  : RFBModule;

const $ = (id) => document.getElementById(id);
const fmtBytes = (n) => {
  if (n == null || !isFinite(n)) return '—';
  const units = ['B','KB','MB','GB','TB'];
  let v = n, i = 0; while (v >= 1024 && i < units.length-1) { v /= 1024; i++; }
  return `${v >= 10 || i === 0 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
};
const fmtPct = (n) => (n == null || !isFinite(n)) ? '—' : `${Number(n).toFixed(1)}%`;
const fmtV = (uV) => (uV == null || !isFinite(uV)) ? '—' : `${(uV/1000000).toFixed(2)} V`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let config = null;
let rfb = null;
let rfbScale = 'fit'; // fit | 1
let lastMetrics = null;
let history = { cpu: [], mem: [] };
const MAX_POINTS = 60;

function pushHist(arr, v) { if (v == null || !isFinite(v)) return; arr.push(v); if (arr.length > MAX_POINTS) arr.shift(); }
function drawSpark(canvasId, values, color) {
  const c = $(canvasId); if (!c) return;
  const ctx = c.getContext('2d');
  const w = c.width, h = c.height;
  ctx.clearRect(0,0,w,h);
  ctx.fillStyle = '#0c131a'; ctx.fillRect(0,0,w,h);
  // grid
  ctx.strokeStyle = '#1a2633'; ctx.lineWidth = 1;
  for (let i=1;i<4;i++){ const y = (h/4)*i; ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke(); }
  if (!values.length) { ctx.fillStyle = '#5e6f82'; ctx.font = '11px Segoe UI'; ctx.fillText('no data', 8, 18); return; }
  const max = 100;
  const step = w / Math.max(MAX_POINTS-1, 1);
  const startX = w - step*(values.length-1);
  ctx.beginPath();
  values.forEach((v,i)=>{ const x=startX+i*step; const y=h - (Math.max(0,Math.min(max,v))/max)*(h-6)-3; i?ctx.lineTo(x,y):ctx.moveTo(x,y); });
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  // fill
  const lastX = startX + (values.length-1)*step;
  ctx.lineTo(lastX, h-2); ctx.lineTo(startX, h-2); ctx.closePath();
  ctx.fillStyle = color + '22'; ctx.fill();
}

function setConnState(state) {
  const pill = $('conn-dot'); const txt = $('conn-text');
  pill.className = 'dot ' + (state === 'ONLINE' ? 'online' : state === 'CONNECTING' ? 'connecting' : 'offline');
  txt.textContent = state;
}

function setText(id, v) { const el=$(id); if(el) el.textContent = (v==null || v==='') ? '—' : String(v); }
function setHtml(id, v) { const el=$(id); if(el) el.innerHTML = v; }

function serviceDot(id, state) {
  const el = $(`svc-${id}`);
  const st = $(`svc-${id}-state`);
  const s = String(state||'unknown');
  if (st) st.textContent = s;
  if (!el) return;
  el.className = 'svc-dot ' + (s === 'active' ? 'ok' : (s === 'inactive' || s === 'failed') ? 'bad' : 'warn');
}

function renderMetrics(m) {
  if (!m) return;
  lastMetrics = m;
  $('last-update').textContent = new Date(m.ts || Date.now()).toLocaleTimeString();
  if (!m.ok) {
    // show stale marker but keep previous values visible
    $('last-update').textContent += ' (stale)';
    setConnState($('conn-text').textContent === 'ONLINE' ? 'CONNECTING' : $('conn-text').textContent);
    addLogLine({ ts: new Date().toISOString(), level:'warn', msg: `Metrics unavailable: ${m.error||'unknown error'}` }, true);
    return;
  }
  setConnState('ONLINE');
  setText('m-hostname', m.hostname || (config?.deviceName || 'device'));
  setText('strip-device', (m.hostname || config?.deviceName || 'device') + (m.uname && m.uname.includes('aarch64') ? '' : ''));
  const os = m.os?.PRETTY_NAME || m.os?.NAME || 'postmarketOS';
  setText('m-os', os);
  const kernel = (m.uname||'').split(/\s+/)[2] || '—';
  setText('m-kernel', kernel);
  setText('m-arch', (m.uname||'').match(/aarch64|x86_64|armv\w+/)?.[0] || '—');
  setText('m-uptime', (m.uptime||'').replace(/.*up\s*/,'').replace(/,\s*\d+\s+user.*/,'') || m.uptime);
  setText('m-load', m.load ? `${m.load.l1.toFixed(2)} / ${m.load.l5.toFixed(2)} / ${m.load.l15.toFixed(2)}` : '—');

  // CPU
  setText('m-cpu-model', m.cpu?.model || 'Unknown');
  setText('m-cpu-cores', m.cpu?.cores || '?');
  const totalCpu = m.cpu?.usage?.cpu;
  setText('m-cpu-usage', fmtPct(totalCpu));
  const cpuBar = $('cpu-bar'); cpuBar.style.width = (totalCpu||0) + '%';
  cpuBar.className = 'bar-fill' + ((totalCpu||0) > 85 ? ' danger' : (totalCpu||0) > 65 ? ' warn' : '');
  setText('cpu-badge', totalCpu!=null ? `${Math.round(totalCpu)}%` : '?');
  pushHist(history.cpu, totalCpu);
  drawSpark('cpu-spark', history.cpu, '#4adf9a');
  // per-core
  const coresEl = $('cpu-cores'); coresEl.innerHTML = '';
  const usage = m.cpu?.usage || {};
  const coreKeys = Object.keys(usage).filter(k=>/^cpu\d+$/.test(k)).sort((a,b)=>parseInt(a.slice(3))-parseInt(b.slice(3)));
  for (const k of coreKeys) {
    const v = usage[k]||0;
    const d = document.createElement('div'); d.className='core';
    d.innerHTML = `<div>${k.toUpperCase()} ${v.toFixed(0)}%</div><div class="core-bar"><div class="core-fill" style="width:${v}%"></div></div>`;
    coresEl.appendChild(d);
  }

  // Memory
  const mem = m.memory || {};
  setText('m-mem-total', fmtBytes(mem.total));
  setText('m-mem-used', fmtBytes(mem.used));
  setText('m-mem-avail', fmtBytes(mem.available));
  setText('m-mem-pct', fmtPct(mem.usedPct));
  const memBar = $('mem-bar'); memBar.style.width = (mem.usedPct||0) + '%';
  memBar.className = 'bar-fill mem' + ((mem.usedPct||0) > 85 ? ' danger' : (mem.usedPct||0) > 70 ? ' warn' : '');
  setText('mem-badge', mem.usedPct!=null ? `${Math.round(mem.usedPct)}%` : '?');
  pushHist(history.mem, mem.usedPct);
  drawSpark('mem-spark', history.mem, '#59a5ff');

  // Disk
  const disk = m.disk || {};
  setText('m-disk-total', fmtBytes(disk.total));
  setText('m-disk-used', fmtBytes(disk.used));
  setText('m-disk-free', fmtBytes(disk.available));
  setText('m-disk-pct', fmtPct(disk.usedPct));
  const diskBar = $('disk-bar'); diskBar.style.width = (disk.usedPct||0) + '%';
  diskBar.className = 'bar-fill disk' + ((disk.usedPct||0) > 90 ? ' danger' : (disk.usedPct||0) > 75 ? ' warn' : '');
  setText('disk-badge', disk.usedPct!=null ? `${Math.round(disk.usedPct)}%` : '?');

  // Battery / thermals
  const bat = (m.batteries||[]).find(b => (b.type||'').toLowerCase() === 'battery') || (m.batteries||[])[0];
  if (bat) {
    setText('m-batt-pct', bat.capacity!=null ? `${bat.capacity}%` : '?');
    setText('m-batt-status', bat.status || '?');
    setText('m-batt-volt', fmtV(bat.voltage_uV));
    setText('strip-battery', bat.capacity!=null ? `${bat.capacity}%${bat.status ? ' ? ' + bat.status : ''}` : (bat.status || '?'));
  } else {
    setText('m-batt-pct','?'); setText('m-batt-status','?'); setText('m-batt-volt','?'); setText('strip-battery','?');
  }
  const thermals = m.thermals || [];
  const maxT = thermals.length ? Math.max(...thermals.map(t=>t.c)) : null;
  setText('m-temp-max', maxT!=null ? `${maxT.toFixed(1)} ?C` : '?');
  setText('strip-temp', maxT!=null ? `${maxT.toFixed(1)} ?C` : '?');
  setText('temp-badge', maxT!=null ? `${maxT.toFixed(0)}?C` : '?');
  const tEl = $('thermals'); tEl.innerHTML = '';
  thermals.filter(t=>/cpu|gpu|battery|pm8953/i.test(t.type||'')).slice(0,8).forEach(t => {
    const chip = document.createElement('span'); chip.className='thermal-chip';
    chip.textContent = `${t.type.replace('-thermal','')}: ${t.c.toFixed(1)}?C`;
    tEl.appendChild(chip);
  });

  // Network
  const ifaces = m.network?.interfaces || [];
  const usb = ifaces.find(i=>i.iface==='usb0');
  setText('m-net-usb', usb ? `${usb.state} ${usb.addr||''}`.trim() : 'not found');
  setText('m-net-phone', config?.sshHost || config?.phoneIp || '-');
  setText('m-net-host', config?.hostIp || (config?.transport === 'usb-wsl' ? '172.16.42.2' : '-'));
  // ssh/vnc from status snapshot (updated separately) - keep existing
  setText('m-net-wifi', m.network?.wifi || '—');

  // Services
  const svc = m.services || {};
  for (const name of ['sshd','phosh-headless','wayvnc','NetworkManager','pipewire']) serviceDot(name, svc[name]);
}

let lastConnPhase = null;
function renderStatus(s) {
  if (!s) return;
  if (s.phase && s.phase !== lastConnPhase) {
    lastConnPhase = s.phase;
    addLogLine({ ts:new Date().toISOString(), level:'info', msg:`Connection phase: ${s.phase}` });
  }
  const online = !!s.connected;
  const connecting = s.phase === 'connecting' || s.phase === 'usb' || s.phase === 'network' || s.phase === 'ssh' || s.phase === 'tunnel';
  setConnState(online ? 'ONLINE' : connecting ? 'CONNECTING' : 'OFFLINE');
  setText('m-net-ssh', s.ssh ? 'connected' : 'down');
  setText('m-net-vnc', s.tunnel ? `listening (localhost:${config?.vncPort||5901})` : 'down');
  setText('conn-phase', s.phase || 'idle');
  const meta = $('screen-meta-text'); if (meta) meta.textContent = online ? `Connected to ${config?.deviceName || 'device'}` : (connecting ? `Connecting (${s.phase || '...'})` : 'Waiting for connection');
  const mode = $('mode-label'); if (mode && (config?.mode || config?.transport)) mode.textContent = String(config.mode || config.transport).toUpperCase();
  if (s.device) setText('m-net-usb', `${s.device.state} (${s.device.busid})`);
  if (s.error) addLogLine({ ts: new Date().toISOString(), level:'error', msg: s.error }, true);
}

let logDedup = { msg:null, ts:0 };
function addLogLine(entry, dedup=false) {
  if (!entry) return;
  const msg = String(entry.msg||'');
  if (dedup && msg === logDedup.msg && Date.now()-logDedup.ts < 5000) return;
  logDedup = { msg, ts: Date.now() };
  const el = $('logs');
  const line = document.createElement('div');
  line.className = `log-line ${entry.level||'info'}`;
  const t = new Date(entry.ts || Date.now()).toLocaleTimeString();
  line.innerHTML = `<span class="ts">${esc(t)}</span><span class="lvl">${esc((entry.level||'info').toUpperCase())}</span><span class="msg">${esc(msg)}</span>`;
  el.appendChild(line);
  // cap
  while (el.children.length > 400) el.removeChild(el.firstChild);
  el.scrollTop = el.scrollHeight;
}

function showOverlay(title, sub, show=true) {
  $('overlay-title').textContent = title;
  $('overlay-sub').textContent = sub;
  $('screen-overlay').classList.toggle('hidden', !show);
}
function setVncState(text) { setText('vnc-state', text); }

function disconnectVnc(reason) {
  if (rfb) {
    try { rfb.removeEventListener('connect', onVncConnect); rfb.removeEventListener('disconnect', onVncDisconnect); rfb.removeEventListener('credentialsrequired', onVncCreds); } catch {}
    try { rfb.disconnect(); } catch {}
    rfb = null;
  }
  setVncState('VNC: disconnected' + (reason ? ` (${reason})` : ''));
  showOverlay('Screen offline', reason || 'Connect to start the live VNC view.', true);
  const meta = $('screen-meta-text'); if (meta) meta.textContent = reason === 'Disconnected by user' ? 'Disconnected by user' : 'Viewer disconnected';
}

function onVncConnect() {
  setVncState('VNC: connected (live)');
  showOverlay('', '', false);
  const meta = $('screen-meta-text'); if (meta) meta.textContent = 'Live view active';
  addLogLine({ ts:new Date().toISOString(), level:'info', msg:'VNC viewer connected (live framebuffer).' });
  applyScale();
}
function onVncDisconnect(e) {
  const clean = e?.detail?.clean;
  const msg = clean ? 'clean disconnect' : 'unexpected disconnect';
  addLogLine({ ts:new Date().toISOString(), level: clean ? 'info':'warn', msg:`VNC disconnected (${msg}).` });
  rfb = null;
  setVncState('VNC: disconnected');
  showOverlay('Screen disconnected', 'The VNC session ended. Use Reconnect viewer or Connect.', true);
}
function onVncCreds() {
  addLogLine({ ts:new Date().toISOString(), level:'error', msg:'VNC server requested credentials (unexpected). No password is stored in the app.' });
}

function applyScale() {
  if (!rfb) return;
  if (rfbScale === 'fit') { rfb.scaleViewport = true; rfb.resizeSession = false; }
  else { rfb.scaleViewport = false; rfb.resizeSession = false; }
  $('btn-vnc-scale').textContent = `Scale: ${rfbScale === 'fit' ? 'Fit' : '1:1'}`;
}

async function connectVnc() {
  if (!config) config = await window.daisy.getConfig();
  if (config.remoteDesktopEnabled === false) {
    setVncState('VNC: disabled');
    showOverlay('Remote desktop disabled', 'Enable remoteDesktop in config.json to use VNC/noVNC.', true);
    return;
  }
  disconnectVnc();
  const url = config.bridgeUrl; // ws://127.0.0.1:6080
  setVncState('VNC: connecting...');
  showOverlay('Connecting screen?', `Opening noVNC to ${url}`, true);
  const meta = $('screen-meta-text'); if (meta) meta.textContent = 'Connecting viewer?';
  try {
    rfb = new RFB($('vnc-container'), url, { credentials: undefined, wsProtocols: ['binary'] });
    rfb.background = '#0a0e13';
    rfb.scaleViewport = true;
    rfb.resizeSession = false;
    rfb.clipViewport = false;
    rfb.dragViewport = false;
    rfb.showDotCursor = true;
    rfb.addEventListener('connect', onVncConnect);
    rfb.addEventListener('disconnect', onVncDisconnect);
    rfb.addEventListener('credentialsrequired', onVncCreds);
  } catch (e) {
    const msg = (e && (e.message || String(e))) || 'unknown error';
    addLogLine({ ts:new Date().toISOString(), level:'error', msg:'Failed to start VNC viewer: '+msg });
    try { fetch('/api/client-log', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({level:'error', msg:'VNC viewer error: '+msg+' | type='+(typeof RFB)+' name='+(RFB&&RFB.name) })}); } catch {}
    showOverlay('VNC error', msg, true);
    setVncState('VNC: error');
  }
}

async function doConnect() {
  const btn = $('btn-connect');
  if (btn) btn.disabled = true;
  setConnState('CONNECTING');
  addLogLine({ ts:new Date().toISOString(), level:'info', msg:`Connecting (${config?.transport || 'ssh'})...` });
  try {
  const res = await window.daisy.connect();
  if (!res.ok) {
    setConnState('OFFLINE');
    addLogLine({ ts:new Date().toISOString(), level:'error', msg: 'Connect failed: ' + (res.error||'unknown') });
    renderStatus(res.status);
    return;
  }
  renderStatus(res.status);
  if (config?.remoteDesktopEnabled !== false) {
    addLogLine({ ts:new Date().toISOString(), level:'info', msg:'Connected. Starting VNC viewer...' });
    await connectVnc();
  } else {
    addLogLine({ ts:new Date().toISOString(), level:'info', msg:'Connected. Remote desktop is disabled in config.' });
  }
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function doDisconnect() {
  const btn = $('btn-disconnect');
  if (btn) btn.disabled = true;
  try {
  disconnectVnc('Disconnected by user');
  const res = await window.daisy.disconnect();
  setConnState('OFFLINE');
  renderStatus(res.status || {});
  addLogLine({ ts:new Date().toISOString(), level:'info', msg:'Disconnected.' });
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function refreshNow() {
  const m = await window.daisy.refreshMetrics();
  renderMetrics(m);
}

function wireUi() {
  $('btn-connect').addEventListener('click', () => doConnect().catch(e=>addLogLine({ts:new Date().toISOString(),level:'error',msg:e.message})));
  $('btn-disconnect').addEventListener('click', () => doDisconnect().catch(e=>addLogLine({ts:new Date().toISOString(),level:'error',msg:e.message})));
  $('btn-refresh').addEventListener('click', () => refreshNow().catch(e=>addLogLine({ts:new Date().toISOString(),level:'error',msg:e.message})));
  $('btn-vnc-reconnect').addEventListener('click', () => connectVnc().catch(e=>addLogLine({ts:new Date().toISOString(),level:'error',msg:e.message})));
  $('btn-vnc-scale').addEventListener('click', () => { rfbScale = rfbScale === 'fit' ? '1' : 'fit'; applyScale(); });
  $('btn-clear-logs').addEventListener('click', async () => { await window.daisy.clearLogs(); $('logs').innerHTML=''; });
  $('btn-export').addEventListener('click', async () => {
    const r = await window.daisy.exportDiagnostics();
    if (r.ok) addLogLine({ts:new Date().toISOString(),level:'info',msg:'Diagnostics exported: '+r.filePath});
    else if (!r.cancelled) addLogLine({ts:new Date().toISOString(),level:'error',msg:'Export failed: '+(r.error||'unknown')});
  });
  $('btn-copy-ip').addEventListener('click', async () => { await window.daisy.copyText(config?.sshHost || config?.phoneIp || ''); addLogLine({ts:new Date().toISOString(),level:'info',msg:'Device IP copied.'}); });
  $('btn-copy-ssh').addEventListener('click', async () => { const host=config?.sshHost||config?.phoneIp||''; const user=config?.sshUser||'user'; const port=config?.sshPort||22; const p = port && port!==22 ? ` -p ${port}` : ''; await window.daisy.copyText(`ssh${p} ${user}@${host}`); addLogLine({ts:new Date().toISOString(),level:'info',msg:'SSH command copied.'}); });
  $('btn-ssh-term').addEventListener('click', async () => { await window.daisy.openSshTerminal(); });
  $('btn-restart-wayvnc').addEventListener('click', () => serviceAction('restart','wayvnc'));
  $('btn-restart-phosh').addEventListener('click', () => serviceAction('restart','phosh-headless'));
}

async function serviceAction(action, service) {
  addLogLine({ts:new Date().toISOString(),level:'warn',msg:`Requested ${action} ${service} (confirmation required)...`});
  const r = await window.daisy.serviceAction(action, service);
  if (r.cancelled) { addLogLine({ts:new Date().toISOString(),level:'info',msg:`${action} ${service} cancelled.`}); return; }
  if (r.ok) addLogLine({ts:new Date().toISOString(),level:'info',msg:`${action} ${service} OK. ${r.output||''}`.trim()});
  else addLogLine({ts:new Date().toISOString(),level:'error',msg:`${action} ${service} failed: ${r.error||'unknown'}`});
}

async function boot() {
  config = await window.daisy.getConfig();
  setText('brand-title', config.deviceName ? 'Control Center' : 'SSH Mobile Control Center');
  setText('brand-device', config.deviceName || 'Mobile device');
  setText('brand-profile', config.profile || config.transport || 'SSH');
  setText('mode-label', String(config.transport || config.mode || '-').toUpperCase());
  setText('screen-shell-title', (config.deviceName || 'device') + ' ? live display');
  setText('m-net-phone', config.sshHost || config.phoneIp || '-');
  setText('m-net-host', config.hostIp || '-');
  if (config.remoteDesktopEnabled === false) {
    setText('vnc-state', 'VNC: disabled by config');
    showOverlay('Remote desktop disabled', 'Enable remoteDesktop in config.json to use VNC/noVNC.', true);
  }
  wireUi();
  window.daisy.onMetrics(renderMetrics);
  window.daisy.onStatus(renderStatus);
  window.daisy.onLog((entry) => addLogLine(entry));
  // load existing logs
  const existing = await window.daisy.getLogs();
  (existing||[]).slice(-100).forEach(e=>addLogLine(e));
  addLogLine({ts:new Date().toISOString(),level:'info',msg:`UI ready. Press Connect to attach and start live monitoring${config?.deviceName ? ' for ' + config.deviceName : ''}.`});
  const st = await window.daisy.getStatus();
  renderStatus(st);
  // If tunnel already up, offer VNC connect automatically (bridge may not be running yet)
  if (st && st.tunnel && config?.remoteDesktopEnabled !== false) {
    addLogLine({ts:new Date().toISOString(),level:'info',msg:'Existing tunnel detected. Click Connect to attach bridge + monitoring, or Reconnect viewer after Connect.'});
  }
}

boot().catch(e => {
  addLogLine({ts:new Date().toISOString(),level:'error',msg:'Boot error: '+e.message});
  console.error(e);
});
