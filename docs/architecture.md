# Architecture

## Components

- **Renderer UI** (`control-center/src/renderer/*`): dashboard, logs, noVNC canvas.
- **Preload/Web adapter**: safe IPC bridge (Electron) or HTTP/SSE adapter (web mode).
- **Main process / Server** (`main.js` / `server.js`): app lifecycle, API, process orchestration.
- **Config** (`lib/config.js`): loads/normalizes config, validates, provides public summary.
- **Connection manager** (`lib/connection.js`): USB attach (usbipd/WSL), network setup, SSH probing, VNC SSH tunnel, local forward self-heal.
- **Monitor** (`lib/monitor.js`): batched SSH command, parses metrics snapshot.
- **Bridge** (`lib/bridge.js`): localhost WebSocket-to-TCP bridge for noVNC.

## Data flow

1. UI requests config/status.
2. User clicks Connect.
3. Connection manager establishes transport-specific prerequisites (USB/WSL only when selected).
4. SSH reachability is confirmed.
5. Optional VNC tunnel is created (`localhost:localPort -> device remoteHost:remotePort`).
6. Bridge listens on localhost and forwards noVNC WS traffic to local tunnel.
7. Monitor polls metrics over SSH and emits snapshots to UI.

## Security boundaries

- UI/API/bridge bind to localhost.
- VNC is expected to be device-local and accessed through SSH tunnel.
- Config supports local secret references (password file/key path); secrets are not stored in example config.
- Logs sanitize obvious password-bearing lines.
