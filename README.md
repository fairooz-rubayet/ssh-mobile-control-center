# SSH Mobile Control Center

SSH Mobile Control Center is a Windows desktop/web control center for Linux mobile devices that expose SSH access. It provides live device monitoring, SSH tunnel management, and an optional embedded VNC/noVNC remote desktop view.

This project was generalized from the original **Daisy Control** setup for a **Xiaomi Mi A2 Lite (codename `daisy`) running postmarketOS**. Daisy support is preserved as the first device profile.

## Features

- SSH-based connection to configurable Linux devices (host/port/user).
- Transport modes: **Wi-Fi/direct TCP/IP** and **USB networking through WSL2** (where supported).
- Optional remote desktop via **VNC over SSH tunnel** + local noVNC/websockify-style WebSocket bridge.
- Live device metrics over a single batched SSH poll (CPU/load/RAM/disk/temps/battery/network/services).
- Connection status, diagnostics export, and live logs.
- Windows-focused launchers and Control Center (Electron or web fallback).
- Configurable device profiles (generic Linux + Daisy/postmarketOS).

## What is supported

- **Tested/original workflow:** Xiaomi Mi A2 Lite (`daisy`) + postmarketOS + USB gadget networking + WayVNC.
- **Intended generic use:** any Linux device you can reach over SSH. Feature availability depends on the device (for example VNC, systemd services, battery/thermal sensors).

The project does **not** claim compatibility with devices that have not been tested.

## Architecture

See [docs/architecture.md](docs/architecture.md) and [docs/PROJECT_AUDIT.md](docs/PROJECT_AUDIT.md).

High level:

```text
Windows Control Center (Electron or browser)
  -> local Node.js API/SSE server
  -> SSH (WSL/OpenSSH helpers)
  -> optional local VNC tunnel (127.0.0.1:<localPort> -> device 127.0.0.1:<remotePort>)
  -> local WS bridge (127.0.0.1:<webPort>)
  -> noVNC viewer in dashboard
```

## Requirements

### Windows

- Windows 10/11
- Node.js 18+ (Node 20+ recommended)
- PowerShell
- OpenSSH client (`ssh.exe`, included on modern Windows)

### For USB mode (Daisy-style)

- WSL2 installed and working
- `usbipd-win` installed
- A Linux device exposing USB gadget networking

### On the device

- SSH server reachable from the Windows machine
- For remote desktop: a VNC server bound to localhost (e.g. WayVNC) or compatible VNC endpoint
- Standard Linux tools improve metrics (`systemctl`, `/proc`, `df`, `ip`, `nmcli`), but missing tools should degrade gracefully

## Quick start

1. Install dependencies:

```powershell
cd control-center
npm install
```

2. Create local config:

```powershell
Copy-Item ..\config.example.json ..\config.json
```

3. Edit `config.json` for your device.

4. Start the Control Center:

```powershell
cd control-center
npm run start:web
```

Or double-click `Start Control Center.bat`.

## Configuration

The app reads `config.json` from the project root (preferred). For backward compatibility it also reads legacy `connection.json` if `config.json` is absent.

See [config.example.json](config.example.json).

### Example (Wi-Fi / direct SSH)

```json
{
  "device": { "name": "My Mobile Device", "profile": "generic-linux", "transport": "wifi" },
  "ssh": { "host": "192.168.1.100", "port": 22, "user": "user", "authMode": "agent" },
  "remoteDesktop": { "enabled": true, "type": "vnc", "remoteHost": "127.0.0.1", "remotePort": 5901, "localPort": 5901, "webPort": 6080 }
}
```

### Example (Daisy USB)

See [profiles/daisy-postmarketos/profile.json](profiles/daisy-postmarketos/profile.json) and [docs/SETUP_DAISY.md](docs/SETUP_DAISY.md).

## Authentication

Supported SSH auth modes:

- `agent` (recommended): uses your SSH agent.
- `key`: uses a local private key file (`ssh.keyPath`).
- `password-file`: reads a local password file (`ssh.passwordFile`) via askpass; intended for local/trusted setups.
- `auto`: picks key/password-file if configured, otherwise agent.

### Security notes

- Do **not** put passwords in `config.json`.
- Do **not** commit `.device-password.txt`, private keys, tokens, or personal configs.
- Prefer SSH keys/agent over password files.
- Password-file mode is supported for compatibility but is less secure than key-based auth.

## USB setup (WSL2)

USB mode is for devices that expose network-over-USB and are attached to WSL2 via `usbipd-win`.

1. Install `usbipd-win`.
2. Configure `usb` section in `config.json` (VID/PID, host IP, phone IP).
3. Set `device.transport` to `usb-wsl`.
4. Start the Control Center and click Connect.

The app can request USB sharing/attach; admin/UAC may be required for `usbipd` bind.

## Wi-Fi / direct setup

1. Ensure the device is reachable over SSH.
2. Set `device.transport` to `wifi` (or `direct`).
3. Set `ssh.host` to the device IP/hostname.
4. Start and connect.

## VNC setup

Remote desktop is optional.

- Set `remoteDesktop.enabled` to `true` only if the device has a working VNC server.
- The VNC server should listen on localhost on the device (default `127.0.0.1:5901`).
- The Control Center creates a local SSH tunnel and a local WebSocket bridge.
- If your device does not support VNC, set `remoteDesktop.enabled` to `false`.

## Troubleshooting

See [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

Common checks:

- SSH reachable: `ssh user@device-ip`
- VNC server active on device (for WayVNC): `systemctl status wayvnc`
- USB mode: confirm `usbipd` sees the device and WSL2 can see the USB network interface

## Security

See [SECURITY.md](SECURITY.md).

- Local-only binds (`127.0.0.1`) for dashboard/bridge.
- No secrets in repo.
- Run `scripts/scan-secrets.ps1` before publishing.

## Adding a new device profile

1. Copy `profiles/generic-linux/profile.json` to `profiles/<your-device>/profile.json`.
2. Fill in defaults (transport, SSH user/port, remote desktop, services).
3. Add a README with tested details and caveats.
4. Test with a real device before claiming support.

## Project layout

- `control-center/` — Node/Electron app (server, UI, connection/monitor logic)
- `scripts/` — helper scripts (launch/tunnel/askpass/scan)
- `profiles/` — device profile examples
- `docs/` — audit/setup/architecture/troubleshooting

## Daisy-specific docs

- [docs/SETUP_DAISY.md](docs/SETUP_DAISY.md)
- [profiles/daisy-postmarketos/README.md](profiles/daisy-postmarketos/README.md)

## License

MIT for original project code — see [LICENSE](LICENSE).

Bundled third-party components (notably noVNC/MPL-2.0 and pako/MIT) retain their upstream licenses. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and license files under `control-center/src/renderer/novnc/`.
