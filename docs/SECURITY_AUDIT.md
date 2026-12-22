# Security Audit Report

Date: 2026-12-22
Scope: `ssh-mobile-control-center` clean release (`<release-dir>`)

## Summary

The original project contained real local secrets and personal machine data. These were **not** copied into the clean release. The release was generalized, re-audited, and hardened before publication.

## Source-workspace risks found (not published)

- Real plaintext device password file (`.device-password.txt`) existed locally. **Excluded from release.**
- Personal LAN IP and local config (`wifi-ip.txt`, `connection.json`) existed locally. **Excluded from release.**
- Local diagnostics/logs/screenshots/firmware images/driver bundles/pmbootstrap artifacts existed locally. **Excluded from release.**
- Legacy scripts contained hardcoded personal paths and predictable askpass temp files. **Generalized/hardened in release.**
- Nested `_publish_prep/.git` history existed in source workspace. **Excluded from release.**

## Remediations applied in release

- Added `.gitignore` for secrets, local config, logs, diagnostics, images, build outputs.
- Added `config.example.json` with no secrets.
- SSH auth supports `agent`, `key`, `password-file`, and `auto` (key/agent preferred).
- Password-file mode hardened:
  - No password values passed on command-line arguments.
  - No password-file path embedded in shell command arguments by Node control-center code.
  - Random temp askpass scripts are created with restrictive permissions and cleaned up after use (best-effort delayed cleanup for interactive terminal windows).
  - Service-restart sudo password (password-file mode only) is piped via process stdin, not argv.
  - Legacy bash tunnel scripts use `mktemp` askpass files and cleanup traps.
- Logs/diagnostics redact password-like lines.
- Local-only binds retained for dashboard/bridge (`127.0.0.1`).
- Secret scan script added (`scripts/scan-secrets.ps1`).
- Third-party license notices added (`THIRD_PARTY_NOTICES.md`, noVNC MPL-2.0 license, pako MIT license).

## Checks performed

| Check | Result | Notes |
|---|---|---|
| Secret scan (`scripts/scan-secrets.ps1`) | PASS | No obvious secret/path patterns found after sanitizing review/audit docs. |
| Manual tracked-file review | PASS | No `.device-password.txt`, `connection.json`, `wifi-ip.txt`, logs, dumps, images, keys in tracked release files. |
| Nested `.git` / unwanted binaries | PASS | Only root `.git` directory present. No firmware images/dumps/logs/private keys found. |
| Personal path/IP/key pattern sweep | PASS | Only scanner pattern strings and expected local filename references remain; no real personal IPs or private keys. |
| `npm audit --omit=dev` (control-center) | PASS | 0 vulnerabilities (prod deps). |
| `npm audit` (control-center, full) | PASS WITH DEV-ONLY FINDINGS | 10 vulnerabilities remain: 0 critical, 5 high, 5 moderate (dev/build toolchain only: electron-builder/app-builder/plist/tar-related chain). No runtime production vulnerabilities. |

## Residual risks / accepted limitations

- Password-file auth remains available for local compatibility (Daisy workflow) but is less secure than SSH key/agent auth. It uses a local plaintext password file chosen by the user; do not commit it.
- Interactive SSH terminal windows may leave a short-lived protected temp askpass script until delayed cleanup.
- SSH host key checking defaults to disabled for local USB-gadget convenience (configurable with `ssh.strictHostKeyChecking`).
- Dev dependency audit still reports 10 non-runtime vulnerabilities in the Electron packaging/build chain; production dependency audit is clean.
- No live device/USB/Wi-Fi/SSH/VNC end-to-end test was performed in this environment.

## Publish decision

No critical/high runtime vulnerabilities found in production dependencies. No secrets/personal data found in tracked release contents. Third-party license notices included. **Publish gate passed for source release.** Dev-toolchain audit items remain documented.
