const net = require('net');
const { WebSocketServer } = require('ws');
const cfg = require('./config');

class VncBridge {
  constructor(logger) {
    this.log = logger || (()=>{});
    this.wss = null;
    this.clients = new Set();
  }

  get running() { return !!this.wss; }

  start(port = cfg.BRIDGE_PORT) {
    if (this.wss) return Promise.resolve({ ok: true, port });
    return new Promise((resolve, reject) => {
      const wss = new WebSocketServer({ host: cfg.BRIDGE_HOST, port, perMessageDeflate: false });
      wss.on('listening', () => {
        this.wss = wss;
        this.log(`VNC bridge listening on ws://${cfg.BRIDGE_HOST}:${port} -> tcp 127.0.0.1:${cfg.LOCAL_VNC_PORT}`);
        resolve({ ok: true, port });
      });
      wss.on('error', (err) => {
        if (!this.wss) reject(err);
        else this.log('Bridge error: ' + err.message);
      });
      wss.on('connection', (ws, req) => {
        const remote = req.socket.remoteAddress;
        if (remote !== '127.0.0.1' && remote !== '::1' && remote !== '::ffff:127.0.0.1') {
          this.log(`Rejected bridge connection from ${remote}`);
          try { ws.close(); } catch {}
          return;
        }
        this.log('noVNC client connected to bridge');
        const tcp = net.createConnection({ host: '127.0.0.1', port: cfg.LOCAL_VNC_PORT });
        this.clients.add(ws);
        let closed = false;
        const cleanup = () => {
          if (closed) return; closed = true;
          this.clients.delete(ws);
          try { ws.close(); } catch {}
          try { tcp.destroy(); } catch {}
        };
        tcp.on('connect', () => this.log('Bridge TCP connected to local VNC tunnel'));
        tcp.on('data', (data) => {
          if (ws.readyState === ws.OPEN) {
            try { ws.send(data, { binary: true }); } catch { cleanup(); }
          }
        });
        tcp.on('error', (err) => { this.log('Bridge TCP error: ' + err.message); cleanup(); });
        tcp.on('close', () => { cleanup(); });
        ws.on('message', (msg) => {
          try { tcp.write(Buffer.isBuffer(msg) ? msg : Buffer.from(msg)); } catch { cleanup(); }
        });
        ws.on('close', () => { this.log('noVNC client disconnected'); cleanup(); });
        ws.on('error', () => cleanup());
      });
    });
  }

  async stop() {
    const wss = this.wss;
    this.wss = null;
    for (const c of this.clients) { try { c.close(); } catch {} }
    this.clients.clear();
    if (wss) await new Promise(res => wss.close(() => res()));
    this.log('VNC bridge stopped.');
  }
}

module.exports = { VncBridge };
