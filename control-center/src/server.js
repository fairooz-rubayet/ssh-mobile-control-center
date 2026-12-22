const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { Monitor } = require('./lib/monitor');
const { ConnectionManager } = require('./lib/connection');
const { VncBridge } = require('./lib/bridge');
const cfg = require('./lib/config');
const { run } = require('./lib/exec');

const ROOT = path.join(__dirname, 'renderer');
let logs = []; const MAX_LOGS=500;
function log(msg, level='info'){ const e={ts:new Date().toISOString(),level,msg:String(msg)}; logs.push(e); if(logs.length>MAX_LOGS) logs=logs.slice(-MAX_LOGS); console.log(`[${level}] ${msg}`); sseSend('log', e); }
const sseClients = new Set();
function sseSend(event, data){ const payload=`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; for(const res of sseClients){ try{res.write(payload);}catch{} } }

const monitor = new Monitor(log);
const conn = new ConnectionManager(log);
conn.onPhase = (s) => { try { sseSend('status', s); } catch {} };
const bridge = new VncBridge(log);
let pollTimer=null, polling=false, lastMetrics=null;
async function pollOnce(){ if(polling) return; polling=true; try{ lastMetrics=await monitor.poll(); sseSend('metrics', lastMetrics); if(!lastMetrics.ok) log('Monitor: '+lastMetrics.error,'warn'); } catch(e){ lastMetrics={ok:false,error:e.message,ts:Date.now()}; sseSend('metrics',lastMetrics); log('Monitor exception: '+e.message,'error'); } finally{ polling=false; } }
async function startPolling(){ if(pollTimer) return; await pollOnce(); pollTimer=setInterval(pollOnce, cfg.POLL_MS); }
function stopPolling(){ if(pollTimer){ clearInterval(pollTimer); pollTimer=null; } polling=false; }

function json(res, code, obj){ const b=Buffer.from(JSON.stringify(obj)); res.writeHead(code, {'Content-Type':'application/json; charset=utf-8','Content-Length':b.length,'Cache-Control':'no-store'}); res.end(b); }
async function readBody(req){ return await new Promise((resolve)=>{ let d=''; req.on('data',c=>{ d+=c; if(d.length>1e6) req.destroy(); }); req.on('end',()=>resolve(d)); req.on('error',()=>resolve('')); }); }

function safePath(urlPath){
  const p = decodeURIComponent(urlPath.split('?')[0]);
  const rel = p === '/' ? '/index.html' : p;
  const full = path.normalize(path.join(ROOT, rel));
  if (!full.startsWith(ROOT)) return null;
  return full;
}
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.map':'application/json','.woff':'font/woff','.woff2':'font/woff2'};

async function handleApi(req,res,parsed){
  const p = parsed.pathname;
  if (req.method==='GET' && p==='/api/config') return json(res,200,{...cfg.toPublicSummary(), mode:'web'});
  if (req.method==='GET' && p==='/api/status') { try { return json(res,200, await conn.quickStatus()); } catch(e){ return json(res,200,{...conn.status(),error:e.message}); } }
  if (req.method==='GET' && p==='/api/logs') return json(res,200, logs.slice(-300));
  if (req.method==='POST' && p==='/api/client-log') { const body = JSON.parse(await readBody(req)||'{}'); log('[UI] ' + (body.msg||''), body.level||'info'); return json(res,200,{ok:true}); }
  if (req.method==='POST' && p==='/api/clear-logs') { logs=[]; return json(res,200,{ok:true}); }
  if (req.method==='GET' && p==='/api/metrics') { if(lastMetrics) return json(res,200,lastMetrics); try{ const m=await monitor.poll(); lastMetrics=m; return json(res,200,m);}catch(e){return json(res,200,{ok:false,error:e.message});} }
  if (req.method==='POST' && p==='/api/connect') {
    try { log('Connect requested'); await conn.connect(); await bridge.start(cfg.BRIDGE_PORT); conn.state.bridge=true; sseSend('status', conn.status()); startPolling().catch(e=>log(e.message,'error')); return json(res,200,{ok:true,status:conn.status()}); }
    catch(e){ log('Connect failed: '+e.message,'error'); return json(res,200,{ok:false,error:e.message,status:conn.status()}); }
  }
  if (req.method==='POST' && p==='/api/disconnect') {
    try { log('Disconnect requested'); stopPolling(); await bridge.stop(); conn.state.bridge=false; await conn.disconnect(); sseSend('status',conn.status()); return json(res,200,{ok:true,status:conn.status()}); }
    catch(e){ return json(res,200,{ok:false,error:e.message,status:conn.status()}); }
  }
  if (req.method==='POST' && p==='/api/refresh') { try{ const m=await monitor.poll(); lastMetrics=m; sseSend('metrics',m); return json(res,200,m);}catch(e){return json(res,200,{ok:false,error:e.message});} }
  if (req.method==='POST' && p==='/api/open-ssh-terminal') {
    const auth = (cfg.SSH_AUTH_MODE && cfg.SSH_AUTH_MODE !== 'auto') ? cfg.SSH_AUTH_MODE
      : (cfg.SSH_KEY_PATH && fs.existsSync(cfg.SSH_KEY_PATH)) ? 'key'
      : (cfg.PASSWORD_FILE && fs.existsSync(cfg.PASSWORD_FILE)) ? 'password-file' : 'agent';
    const sshArgs = [];
    if (!cfg.SSH_STRICT_HOST_KEY_CHECKING) sshArgs.push('-o StrictHostKeyChecking=no','-o UserKnownHostsFile=/dev/null');
    if (cfg.SSH_PORT && cfg.SSH_PORT !== 22) sshArgs.push('-p ' + cfg.SSH_PORT);
    if (auth === 'key') sshArgs.push('-i ' + (cfg.SSH_KEY_PATH||''), '-o IdentitiesOnly=yes');
    else if (auth === 'password-file') sshArgs.push('-o PreferredAuthentications=password','-o PubkeyAuthentication=no');
    const target = cfg.SSH_USER + '@' + cfg.SSH_HOST;
    let bashCmd;
    if (auth === 'password-file') {
      const passWsl = (typeof cfg.toWslPasswordPath === 'function') ? cfg.toWslPasswordPath() : '';
      if (!passWsl) return json(res,200,{ok:false,error:'Password file not configured'});
      bashCmd = "umask 077; export SSH_ASKPASS_REQUIRE=force SSH_ASKPASS=/tmp/smcc-askpass.sh DISPLAY=:0; cat > /tmp/smcc-askpass.sh <<'SH'\n#!/bin/bash\ntr -d '\\r\\n' < '" + passWsl.replace(/'/g, "'\\''") + "'\nSH\nchmod 700 /tmp/smcc-askpass.sh; exec ssh " + sshArgs.join(' ') + " " + target;
    } else {
      bashCmd = "exec ssh " + sshArgs.join(' ') + " " + target;
    }
    const cmd = `wsl.exe -u ${cfg.WSL_USER || 'root'} -e bash -lc "${bashCmd.replace(/"/g, '\\\"')}"`;
    await run('cmd.exe', ['/c', 'start', 'SSH Terminal', 'cmd.exe', '/k', cmd], { timeoutMs: 10000 });
    log('Opened SSH terminal window');
    return json(res,200,{ok:true});
  }
  if (req.method==='POST' && p==='/api/export-diagnostics') {
    const status = await conn.quickStatus().catch(e=>({error:e.message}));
    const payload = { exportedAt:new Date().toISOString(), status, lastMetrics, logs: logs.slice(-200).map(l=>({...l,msg:String(l.msg).replace(/password[^\s]*/gi,'[redacted]')})) };
    const filePath = path.join(cfg.BASE_DIR, `diagnostics-${Date.now()}.txt`);
    fs.writeFileSync(filePath, JSON.stringify(payload,null,2),'utf8');
    log('Diagnostics exported to '+filePath);
    return json(res,200,{ok:true,filePath});
  }
  if (req.method==='POST' && p==='/api/service-action') {
    const body = JSON.parse(await readBody(req)||'{}');
    const {action, service} = body;
    const allowed = Array.isArray(cfg.MONITOR_SERVICES) && cfg.MONITOR_SERVICES.length ? cfg.MONITOR_SERVICES : ['sshd','phosh-headless','wayvnc','NetworkManager','pipewire'];
    const allowedActions=['restart','status'];
    if(!allowed.includes(service) || !allowedActions.includes(action)) return json(res,200,{ok:false,error:'Not allowed'});
    if(action==='restart'){ return json(res,200,{ok:false,error:'Restart requires confirmation in the desktop app UI. Use the desktop app for confirmed restarts, or run manually over SSH.'}); }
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
    const remoteCmd = `systemctl status ${service} --no-pager | head -20`;
    const q = (v) => "'" + String(v).replace(/'/g, "'\\''") + "'";
    const sshCmd = 'ssh ' + sshArgs.map(q).join(' ') + ' ' + q(remoteCmd);
    let bashCmd;
    if (auth === 'password-file') {
      const passWsl = (typeof cfg.toWslPasswordPath === 'function') ? cfg.toWslPasswordPath() : '';
      if (!passWsl) return json(res,200,{ok:false,error:'Password file not configured'});
      bashCmd = "umask 077; export SSH_ASKPASS_REQUIRE=force SSH_ASKPASS=/tmp/smcc-askpass.sh DISPLAY=:0; cat > /tmp/smcc-askpass.sh <<'SH'\n#!/bin/bash\ntr -d '\\r\\n' < " + q(passWsl) + "\nSH\nchmod 700 /tmp/smcc-askpass.sh; setsid -w " + sshCmd;
    } else {
      bashCmd = "setsid -w " + sshCmd;
    }
    const r = await run('wsl.exe',['-u', cfg.WSL_USER || 'root','-e','bash','-lc',bashCmd],{timeoutMs:20000});
    const out=(r.stdout||'').replace(/Warning: Permanently added[^\n]*\n?/g,'').trim().slice(0,2000);
    const err=(r.stderr||'').replace(/Warning: Permanently added[^\n]*\n?/g,'').replace(/.*password.*/gi,'[redacted]').trim().slice(0,1000);
    return json(res,200,{ok:r.ok, output:out, error:r.ok?undefined:err});
  }
  return json(res,404,{ok:false,error:'not found'});
}

const server = http.createServer(async (req,res)=>{
  try {
    const parsed = new URL(req.url, `http://${req.headers.host||'127.0.0.1'}`);
    if (parsed.pathname === '/api/events') {
      res.writeHead(200, {'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'keep-alive','Access-Control-Allow-Origin':'null'});
      res.write(`event: hello\ndata: {"ok":true}\n\n`);
      sseClients.add(res);
      req.on('close', ()=>sseClients.delete(res));
      return;
    }
    if (parsed.pathname.startsWith('/api/')) return await handleApi(req,res,parsed);
    const file = safePath(parsed.pathname);
    if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(file).toLowerCase();
    const buf = fs.readFileSync(file);
    res.writeHead(200, {'Content-Type': MIME[ext]||'application/octet-stream', 'Content-Length': buf.length, 'Cache-Control':'no-store'});
    res.end(buf);
  } catch(e){ log('HTTP error: '+e.message,'error'); try{ json(res,500,{ok:false,error:e.message}); }catch{} }
});

function openAppWindow(url) {
  const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const edge2 = 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe';
  const browser = fs.existsSync(edge) ? edge : fs.existsSync(edge2) ? edge2 : null;
  if (browser) {
    run(browser, ['--app='+url, '--window-size=1500,960'], { timeoutMs: 5000 }).catch(()=>{});
    log('Opened Edge app window');
  } else {
    run('cmd.exe',['/c','start','',url],{timeoutMs:5000}).catch(()=>{});
    log('Opened default browser');
  }
}

async function main(){
  await bridge.start(cfg.BRIDGE_PORT).catch(e=>log('Bridge start failed: '+e.message,'error'));
  server.on('error', (e) => {
    if (e && e.code === 'EADDRINUSE') {
      const url = `http://127.0.0.1:${cfg.APP_PORT}`;
      log(`Port ${cfg.APP_PORT} is already in use. Opening existing Control Center at ${url}`);
      openAppWindow(url);
      setTimeout(() => process.exit(0), 800);
      return;
    }
    log('Server error: ' + (e && e.message ? e.message : e), 'error');
    process.exit(1);
  });
  server.listen(cfg.APP_PORT, '127.0.0.1', async ()=>{
    const url = `http://127.0.0.1:${cfg.APP_PORT}`;
    log(`${cfg.DEVICE_NAME || 'SSH Mobile Control Center'} (web mode) listening at ${url}`);
    try {
      const st = await conn.quickStatus(); sseSend('status', st);
      if (st.connected) { log('Existing connection detected; starting monitoring.'); startPolling().catch(e=>log(e.message,'warn')); }
    } catch(e) { log('Initial status probe: '+e.message,'warn'); }
    openAppWindow(url);
  });
}

process.on('SIGINT', async ()=>{ stopPolling(); await bridge.stop().catch(()=>{}); await conn.stopTunnel().catch(()=>{}); process.exit(0); });
main().catch(e=>{ console.error(e); process.exit(1); });
