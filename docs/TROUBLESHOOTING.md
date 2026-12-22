# Troubleshooting

## Config validation errors

- Ensure `config.json` is valid JSON.
- Check required fields: `ssh.host`, `ssh.user`, `ssh.port`.
- For `password-file` auth, the file must exist locally.
- For `key` auth, `ssh.keyPath` must exist.

## SSH not reachable

- Verify host/IP and port.
- Test manually: `ssh user@host`.
- USB mode: confirm device is booted (not fastboot), USB networking is enabled, and `usbipd` attached the device to WSL.
- Wi-Fi mode: confirm the device IP is current.

## Tunnel did not come up

- Confirm SSH works first.
- Confirm VNC server is running on the device and listening on the configured `remoteHost:remotePort`.
- Check if local port is already in use.
- Check logs in the Control Center.

## Metrics stale/unavailable

- SSH may have dropped; use Connect/Refresh.
- Some devices may not expose all metrics (battery/thermal/systemd). Missing metrics should not crash the app.

## USB mode issues (Windows/WSL)

- Install `usbipd-win`.
- Run `usbipd list` in PowerShell to confirm the device is visible.
- If device shows "Not shared", bind may require admin/UAC.
- Ensure WSL2 is installed and a distro is available.

## Remote desktop disabled

- Set `remoteDesktop.enabled` to `true` and configure VNC ports.
- If the device has no VNC server, leave it disabled and use SSH/metrics only.

## Secret/publication safety

- Do not commit `config.json`, `.device-password.txt`, `wifi-ip.txt`, logs, diagnostics, or images.
- Run `powershell -ExecutionPolicy Bypass -File scripts/scan-secrets.ps1` before publishing.
