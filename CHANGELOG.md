# Changelog

## 1.0.0 - 2026-12-22

Initial public release of **SSH Mobile Control Center** (generalized from the original Daisy Control project).

### Added
- Generic config schema (`config.example.json`) with device/SSH/remote-desktop/USB/monitoring sections.
- Backward-compatible legacy `connection.json` support (`mode`, `phoneIp`, `hostIp`).
- Device profile structure (`profiles/generic-linux`, `profiles/daisy-postmarketos`).
- Security scan script (`scripts/scan-secrets.ps1`).
- Project documentation: audit, architecture, setup, troubleshooting, security report.

### Changed
- Generalized control center naming and UI to support configurable devices.
- Made remote desktop (VNC/noVNC) optional/configurable.
- Removed hardcoded personal paths from source/scripts where practical.
- Improved SSH auth configuration (agent/key/password-file modes).
- Sanitized local-forward/proxy defaults.

### Security
- Added `.gitignore` rules for secrets, logs, images, and local state.
- Added publication checklist and secret scanning workflow.
- Kept local-only bind defaults for dashboard/bridge.

### Preserved
- Original Daisy (Xiaomi Mi A2 Lite / postmarketOS) USB+WSL workflow as a profile/default-compatible path.
- Existing monitoring, SSH tunnel, VNC bridge, and web/Electron control-center behavior.
