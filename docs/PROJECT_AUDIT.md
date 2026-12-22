# Project Audit — Daisy Control / SSH Mobile Control Center

Date: 2026-12-22 (audit performed during generalization pass)  
Workspace audited: `C:\Users\<user>\pmos-daisy`

## 1. Project structure (observed)

### Core application (the working product)
- `control-center/` — Node.js desktop/web control center
  - `package.json` — app metadata, scripts (`start` = Electron, `start:web` = Node server), deps: `ws`, `@novnc/novnc`; devDeps: `electron`, `electron-builder`.
  - `start-control-center.bat` — Windows launcher (prefers Electron, falls back to web mode).
  - `src/main.js` — Electron main process: creates window, wires IPC, owns Monitor/ConnectionManager/VncBridge, polls metrics, exports diagnostics.
  - `src/server.js` — Web fallback: HTTP server + SSE + REST API, serves renderer, same core managers, opens Edge/Chrome in app mode.
  - `src/preload.js` — contextBridge API (`window.daisy`) for renderer.
  - `src/lib/config.js` — loads `connection.json` overrides; hardcoded Daisy defaults (USB gadget IPs, paths, scripts).
  - `src/lib/connection.js` — connection orchestration: usbipd detect/attach, WSL USB network setup, SSH reachability, SSH VNC tunnel, localhost forward self-heal, status probing.
  - `src/lib/monitor.js` — single batched SSH command collects metrics (host/os/uptime/load/cpu/mem/disk/thermal/battery/net/services); parses into structured snapshot.
  - `src/lib/bridge.js` — local WebSocket (`127.0.0.1:6080`) <-> TCP (`127.0.0.1:5901`) bridge for noVNC; rejects non-loopback clients.
  - `src/lib/exec.js` — `spawn` wrapper with timeout, stdout/stderr caps, PowerShell helper.
  - `src/renderer/index.html`, `app.js`, `styles.css`, `web-adapter.js`, `novnc/` — dashboard UI + noVNC client.

### Root helper scripts (device-specific / legacy personal workflow)
- `start-daisy-desktop.ps1` — USB attach + WSL net + SSH tunnel + launch VNC viewer (standalone desktop flow).
- `start-daisy-desktop-wifi.ps1` — Wi-Fi SSH reachability + tunnel + launch VNC viewer.
- `connect-daisy.ps1` — simple USB attach + WSL ssh interactive.
- `start-daisy-sd-hub.ps1` / `sd-hub.py` / `Start Daisy SD Hub.bat` — SD card file browser served on phone, accessed via SSH tunnel.
- `_launcher_net.sh`, `_launcher_ping.sh`, `_launcher_ping_wifi.sh`, `_launcher_tunnel.sh`, `_launcher_tunnel_wifi.sh` — WSL bash helpers used by PS/control-center.
- `_daisy_askpass.cmd` — Windows askpass helper that prints `.device-password.txt` (secret-bearing pattern).
- `_portproxy_5901.js` — localhost TCP forward (used as WSL localhost-forwarding self-heal).
- `Start Daisy Control Center.bat` — root launcher.

### Non-product / sensitive / generated / device-image artifacts (must NOT be published)
- `.device-password.txt` — **real device password (secret)**.
- `wifi-ip.txt` — personal LAN IP (`<redacted-lan-ip>` observed).
- `connection.json` — personal local config (contains real Wi-Fi IP).
- `daisy-diagnostics-1797899462154.txt`, `desktop-performance-report.txt`, `gui-diagnostics.txt`, `daisy-capability-audit.txt`, etc. — personal diagnostics.
- `*.log` (many) — local build/flash/watch logs.
- `qcom-msm8953*.img*`, `lk2nd*.img` — device/firmware images (large, device-specific).
- `screenshots/` — personal screenshots.
- `google-usb-driver/` — bundled driver package (binary/3rd party; not needed in source repo).
- `pmbootstrap-*`, `run-install*.sh`, `fix-*.sh/py`, `init-driver.py`, monitor/flash ps1 scripts — device bring-up / flashing history (personal, device-specific).
- `wayvnc.service`, `phosh-headless.service` — device service units (useful as reference; keep only sanitized examples if needed).
- `control-center/node_modules/` — installed dependencies (generated).
- `control-center/server.out.log`, `server.err.log` — runtime logs.
- `_publish_prep/` — earlier publish staging attempt; contains a nested git repo and copied source.

## 2. Entry points

- Primary user entry: `Start Daisy Control Center.bat` -> `control-center/start-control-center.bat` -> Electron (`npm start`/`npx electron .`) or web fallback (`node src/server.js`).
- Direct web: `cd control-center && npm run start:web`.
- Direct electron: `cd control-center && npm start`.
- Standalone legacy desktop flows: `start-daisy-desktop.ps1` (USB) / `start-daisy-desktop-wifi.ps1` (Wi-Fi).
- SD hub: `Start Daisy SD Hub.bat` -> `start-daisy-sd-hub.ps1` + `sd-hub.py` on device.

## 3. Startup / runtime sequence (control-center)

1. `main.js`/`server.js` loads config, creates Monitor/ConnectionManager/VncBridge.
2. VNC bridge started early on `127.0.0.1:6080`.
3. UI loads (`index.html` + `web-adapter.js` + `app.js`); renderer fetches `/api/config`, status, logs via preload/HTTP.
4. `quickStatus()` probes USB/SSH/tunnel/bridge and may self-heal WSL localhost forwarding.
5. User clicks Connect: `ConnectionManager.connect()` -> (USB) usbipd attach + WSL net setup + SSH wait + tunnel; (Wi-Fi) SSH wait + tunnel. Then bridge ensured, polling starts.
6. `Monitor.poll()` runs one batched SSH command every 2.5s, parses metrics, pushes to UI via IPC/SSE.
7. Renderer opens noVNC to `ws://127.0.0.1:6080` which bridges to local tunnel `127.0.0.1:5901`.
8. Disconnect stops polling, stops bridge-owned tunnel/local-forward (scoped), leaves phone services untouched.

## 4. Connection architecture

- **USB mode:** Windows `usbipd` attaches phone USB gadget to WSL2 -> WSL script configures `usb0`/`enx*` host-side IP `172.16.42.2/24` -> SSH to phone `172.16.42.1` -> SSH local forward `127.0.0.1:5901 -> phone 127.0.0.1:5901`.
- **Wi-Fi mode:** direct SSH to phone LAN IP (from config / `wifi-ip.txt` historically) -> same local VNC forward.
- **Tunnel ownership:** only app-owned tunnel process is killed; stale daisy-specific forwards are cleaned by exact pattern. Local TCP proxy (`_portproxy_5901.js`) self-heals missing WSL localhost forwarding.
- **VNC bridge:** Node `ws` server on localhost forwards WebSocket binary frames to TCP VNC.

## 5. Device-specific functionality / assumptions (Daisy-coupled)

- Hardcoded device name/labels: "Daisy Control Center", "Xiaomi Mi A2 Lite (daisy)", "qcom-msm8953".
- Hardcoded default IPs: phone `172.16.42.1`, host `172.16.42.2` (USB gadget scheme).
- Hardcoded USB VID:PID detection for `18d1:d001` (pmOS) and `18d1:d00d` (fastboot).
- Hardcoded user `user`, ports 5901/6080/8765, service names `phosh-headless`, `wayvnc`.
- Hardcoded paths: `C:\Users\<user>\pmos-daisy`, `/mnt/c/Users/<user>/pmos-daisy`.
- Hardcoded WSL distro/user assumptions (`wsl -u root ...`, Debian/Ubuntu tools).
- Password auth only; password file name/path fixed; askpass scripts embed absolute paths.
- Wi-Fi mode reads/writes `wifi-ip.txt` and uses Windows OpenSSH + askpass cmd.
- Scripts assume `usbipd` installed at default path.
- Monitor/service actions assume `systemctl` services named `phosh-headless` and `wayvnc` and a `sudo -S` path.
- SD hub assumes `/mnt/sdcard` and port 8787.

## 6. Dependencies & external tools

- Node.js runtime + npm packages (`ws`, `@novnc/novnc`, dev: `electron`, `electron-builder`).
- Windows PowerShell / cmd.
- WSL2 + Linux tools: `bash`, `ip`, `awk`, `ssh`, `setsid`, `pkill`, `cat`, `tr`.
- `usbipd-win` (USB mode).
- Windows OpenSSH (`ssh.exe`) used by Wi-Fi standalone script/server tunnel path.
- Optional: Edge/Chrome for web fallback window; TigerVNC/RealVNC for standalone desktop scripts.
- On device: `sshd`, WayVNC/VNC server, `systemctl`, `/proc`, `/sys`, `df`, `ip`, `nmcli` (optional).

## 7. Security concerns (critical)

1. **Real password committed-by-risk on disk:** `.device-password.txt` contains a real device password (plaintext). Must never be published.
2. **Password exposure via command line / process args:** current implementation passes password into shell commands (e.g. `PW=$(tr -d ... < /mnt/c/.../.device-password.txt); printf '%s\n' "$PW" | ... sudo -S ...` and embedded in WSL bash strings). This risks exposure via process listings / logs. Also askpass scripts print password.
3. **Hardcoded personal paths:** `C:\Users\<user>\...` and `/mnt/c/Users/<user>/...` throughout source/scripts/logs.
4. **Personal IP/config present:** `wifi-ip.txt` and `connection.json` contain real LAN IP; `connection.json` tracked in working dir state.
5. **Diagnostics/logs may contain sensitive environment data:** diagnostics export includes status/metrics/logs; logs can include paths; old diagnostic txt files exist in workspace.
6. **No secret scanning / .gitignore in source root:** root has no `.gitignore`; `control-center` has no `.gitignore` either. `node_modules`, logs, images, password file could be committed by accident.
7. **`_publish_prep` contains nested git repo and copied artifacts** — confusing and risky.
8. **SSH host key checking disabled** (`StrictHostKeyChecking=no`, `UserKnownHostsFile=/dev/null`) — acceptable for local USB gadget but should be documented as a trust tradeoff; configurable preferred.
9. **Web server binds localhost only (good)**; bridge binds localhost only and rejects non-loopback (good).
10. **Service restart uses sudo with password over SSH** — functional but sensitive; needs careful handling and clear documentation.
11. **Standalone scripts contain hardcoded personal paths and password-file reads.**

## 8. Generalization opportunities

- Introduce a validated config schema (`config.json`) with device profile, transport, SSH auth, remote desktop settings, paths; keep `connection.json` as legacy alias/migration input.
- Make transport pluggable: `usb-wsl`, `wifi`, `direct` (generic TCP/SSH). Keep Daisy USB gadget as a profile/transport preset.
- Make remote desktop optional (`enabled`, protocol, ports) so SSH-only devices work.
- Generalize auth: SSH agent (default), key path, password prompt/file (local only). Never log secrets.
- Replace hardcoded paths with `BASE_DIR` / script-relative resolution; generate WSL paths dynamically.
- Move Daisy-specific USB IDs/net defaults into `profiles/daisy-postmarketos/`.
- Make UI labels/config-driven (device name, transport, host, services list optional).
- Keep standalone scripts but parameterize them; provide generic launchers.
- Add `.gitignore`, example config, docs, security scan, and clean release export.

## 9. Files safe to publish (after generalization/sanitization)

- `control-center/src/**` (sanitized)
- `control-center/package.json`, `control-center/package-lock.json` (regenerated/checked), `control-center/start-control-center.bat`
- generic scripts under `scripts/` or root (sanitized)
- `profiles/` (generic + daisy example)
- `config.example.json`, `.env.example` (if used)
- `README.md`, `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, `docs/**`
- `.gitignore`

## 10. Files that must never be published

- `.device-password.txt`, any `*.pem/*.key/*.ppk/id_*`, askpass files that print secrets
- `connection.json`, `wifi-ip.txt`, personal diagnostics/logs
- `node_modules/`, `dist/`, build outputs
- OS images (`*.img`, `*.img.xz`, `*.sha256`), flash/pmbootstrap logs/artifacts
- `screenshots/`, `google-usb-driver/`
- `_publish_prep/` (contains nested .git and may contain stale copies)

## 11. Recommended publication strategy

1. Generalize code in place with backward-compatible defaults for Daisy.
2. Run syntax/tests and a real security scan.
3. Create clean `C:\Users\<user>\ssh-mobile-control-center-release` containing only allowlisted sanitized files.
4. Initialize a fresh git repo there (no history copied), review staged diff, then commit.
5. Only push after explicit user approval.

