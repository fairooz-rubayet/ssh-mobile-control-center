# Changelog

## 1.0.0 - 2026-12-22

Initial public release of **SSH Mobile Control Center** (generalized from the original Daisy Control project).

### Added
- Generic config schema (`config.example.json`) with device/SSH/remote-desktop/USB/monitoring sections.
- Backward-compatible legacy `connection.json` support (`mode`, `phoneIp`, `hostIp`).
- Device profile structure (`profiles/generic-linux`, `profiles/daisy-postmarketos`).
- Security scan script (`scripts/scan-secrets.ps1`).
- Project documentation: audit, architecture, setup, troubleshooting, security/test/review reports.
- Third-party notices (`THIRD_PARTY_NOTICES.md`) and bundled upstream license files for noVNC/pako.

### Changed
- Generalized control center naming and UI to support configurable devices.
- Made remote desktop (VNC/noVNC) optional/configurable.
- Removed hardcoded personal paths from source/scripts where practical.
- Improved SSH auth configuration (agent/key/password-file/auto modes; key/agent preferred).
- Sanitized local-forward/proxy defaults.
- Daisy USB launcher now fails with a clear message when configured transport is not `usb-wsl`.

### Security
- Added `.gitignore` rules for secrets, logs, images, and local state.
- Added publication checklist and secret scanning workflow.
- Kept local-only bind defaults for dashboard/bridge.
- Password-file SSH auth hardened: no password values passed on command-line arguments; no password-file path embedded in shell command arguments; askpass helpers use random temp files with restrictive permissions and cleanup where possible.
- Service-restart sudo password (password-file mode only) is piped via process stdin, not command arguments.
- Updated dependencies to resolve production audit findings (`ws` updated; dev toolchain updated).

### Preserved
- Original Daisy (Xiaomi Mi A2 Lite / postmarketOS) USB+WSL workflow as a profile/default-compatible path.
- Existing monitoring, SSH tunnel, VNC bridge, and web/Electron control-center behavior.
