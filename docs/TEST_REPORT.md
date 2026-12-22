# Test Report

Date: 2026-12-22
Project: `ssh-mobile-control-center` (release: `<release-dir>`)

## Environment

- OS: Windows (local workspace)
- Node.js: v24.13.1
- npm: available (used for audit/lock updates)
- No physical device connected/modified

## Passed tests/checks

| Check | Result | Notes |
|---|---|---|
| `node --check control-center/src/lib/auth.js` | PASS | New auth helper |
| `node --check control-center/src/lib/config.js` | PASS |  |
| `node --check control-center/src/lib/exec.js` | PASS |  |
| `node --check control-center/src/lib/bridge.js` | PASS |  |
| `node --check control-center/src/lib/monitor.js` | PASS |  |
| `node --check control-center/src/lib/connection.js` | PASS |  |
| `node --check control-center/src/main.js` | PASS |  |
| `node --check control-center/src/server.js` | PASS |  |
| `node --check control-center/src/preload.js` | PASS |  |
| `node --check control-center/src/renderer/web-adapter.js` | PASS |  |
| `node --check control-center/src/renderer/app.js` | PASS | ES module |
| PowerShell parse: `start-daisy-desktop.ps1` | PASS |  |
| PowerShell parse: `start-daisy-desktop-wifi.ps1` | PASS |  |
| PowerShell parse: `connect-daisy.ps1` | PASS |  |
| PowerShell parse: `start-daisy-sd-hub.ps1` | PASS |  |
| PowerShell parse: `scripts/scan-secrets.ps1` | PASS |  |
| Bash `-n`: `scripts/_launcher_net.sh` | PASS |  |
| Bash `-n`: `scripts/_launcher_ping.sh` | PASS |  |
| Bash `-n`: `scripts/_launcher_ping_wifi.sh` | PASS |  |
| Bash `-n`: `scripts/_launcher_tunnel.sh` | PASS |  |
| Bash `-n`: `scripts/_launcher_tunnel_wifi.sh` | PASS |  |
| Bash `-n`: `scripts/_askpass.sh` | PASS |  |
| Config validation smoke (invalid case) | PASS | Missing host/invalid port reported |
| Config validation smoke (valid wifi/no-VNC) | PASS | Accepted |
| Auth helper smoke test | PASS | Random temp askpass scripts created; no password embedded in script content; cleanup works |
| `exec.run` stdin input smoke test | PASS | Used for sudo password piping path |
| Secret scan (`scripts/scan-secrets.ps1`) | PASS | No obvious secret/path patterns found |
| Manual tracked-content review for secrets/paths/IPs/keys | PASS | No real secrets/personal IPs/private keys in tracked release |
| `npm audit --omit=dev --json` | PASS | 0 vulnerabilities (prod) |
| `npm audit --json` (full) | PASS WITH DEV-ONLY FINDINGS | 10 vulns (0 critical, 5 high, 5 moderate), dev/build chain only |

## Not performed (not claimed)

- Live USB/usbipd device attach test
- Live Wi-Fi/SSH connection test
- Live VNC tunnel/noVNC desktop test
- Real service restart against a device
- Electron binary packaging/install test
- End-to-end device monitoring against real hardware

## Notes

- Production (runtime) dependency audit is clean.
- Remaining npm audit findings are limited to dev/build dependencies (Electron/electron-builder packaging chain). They were not treated as runtime blockers but are documented.
- Password-file auth was hardened, but key/agent auth remains the recommended mode.
