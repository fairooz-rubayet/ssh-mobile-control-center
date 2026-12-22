# Test Report

Date: 2026-12-22
Project: `ssh-mobile-control-center` (clean release)

## Environment

- OS: Windows (workspace)
- Node.js: v24.13.1 (local)
- No real device connected during tests (per instructions)

## Automated/static checks

| Check | Result | Notes |
|---|---|---|
| `node --check` `control-center/src/main.js` | PASS |  |
| `node --check` `control-center/src/server.js` | PASS |  |
| `node --check` `control-center/src/lib/config.js` | PASS |  |
| `node --check` `control-center/src/lib/connection.js` | PASS |  |
| `node --check` `control-center/src/lib/monitor.js` | PASS |  |
| `node --check` `control-center/src/lib/bridge.js` | PASS |  |
| `node --check` `control-center/src/lib/exec.js` | PASS |  |
| `node --check` `control-center/src/preload.js` | PASS |  |
| `node --check` `control-center/src/renderer/web-adapter.js` | PASS |  |
| `node --check` `control-center/src/renderer/app.js` | PASS | ES module |
| PowerShell parse: `start-daisy-desktop.ps1` | PASS | Parser tokenization |
| PowerShell parse: `start-daisy-desktop-wifi.ps1` | PASS |  |
| PowerShell parse: `connect-daisy.ps1` | PASS |  |
| PowerShell parse: `start-daisy-sd-hub.ps1` | PASS |  |
| PowerShell parse: `scripts/scan-secrets.ps1` | PASS |  |
| Bash syntax (`bash -n`) for scripts | PASS | `_launcher_net.sh`, `_launcher_ping*.sh`, `_launcher_tunnel*.sh`, `_askpass.sh` |
| Config load smoke (`require` config) | PASS | Loaded legacy-compatible defaults (`usb-wsl`, host `172.16.42.1`, validation ok) |
| Config validation (invalid case) | PASS | Missing host/invalid port reported |
| Config validation (valid Wi-Fi case) | PASS | `remoteDesktop.enabled=false` accepted |
| Secret scan (`scripts/scan-secrets.ps1`) on release | PASS | No obvious secret/path patterns found |
| Manual release grep for personal IP/path/keys | PASS | No real secrets/personal paths; expected filename references only |

## Not run (requires device / user environment)

- Real USB attach (`usbipd`) / WSL USB network setup
- Real SSH connection to Daisy or other device
- Real VNC tunnel/noVNC live screen
- Electron packaging (`npm run dist`)
- End-to-end UI interaction against a live device

## Known limitations

- Generic support is config-driven but only the original Daisy/postmarketOS workflow is historically proven by the existing project context.
- Password auth is supported for compatibility; key/agent is recommended.
- Some monitor fields depend on Linux tools/services present on the target device.
