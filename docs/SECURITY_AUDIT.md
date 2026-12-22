# Security Audit Report

Date: 2026-12-22
Scope: `ssh-mobile-control-center` clean release prepared from `pmos-daisy`

## Summary

The original project contained real local secrets and personal machine data. These were **not** copied into the clean release. Source was generalized to reduce secret/path exposure.

## Critical findings in source workspace (not published)

- `.device-password.txt` contained a real plaintext device password. **Excluded from release.**
- `wifi-ip.txt` contained a personal LAN IP. **Excluded from release.**
- `connection.json` contained personal/local connection details. **Excluded from release.**
- `daisy-diagnostics-*.txt`, logs, screenshots, and other diagnostics/artifacts existed locally. **Excluded from release.**
- `_daisy_askpass.cmd` contained a hardcoded personal path. **Replaced by generic `scripts/_askpass.cmd` wrapper pattern in source; legacy file excluded from release.**
- Legacy scripts contained hardcoded `C:\Users\<user>` / `/mnt/c/Users/<user>` paths. **Generalized in source; release contains generalized scripts.**
- `_portproxy_5901.js` contained a hardcoded personal WSL IP default. **Sanitized.**
- Firmware images, Google USB driver bundle, pmbootstrap/flash logs, and nested `_publish_prep/.git` history were present in workspace. **Excluded from release.**

## Remediations applied

- Added `.gitignore` covering secrets, local config, logs, diagnostics, images, build outputs.
- Added `config.example.json` with no secrets.
- Added SSH auth modes: agent/key/password-file (auto selection). No password in config.
- Generalized scripts to use `$PSScriptRoot` / script-relative paths / env vars.
- Removed hardcoded personal paths from release source/scripts.
- Added secret scan script (`scripts/scan-secrets.ps1`).
- Sanitized audit doc in release to remove personal IP/path literals.

## Checks performed

- Manual review of staged release file list (`git status` before commit).
- Pattern scan (`scripts/scan-secrets.ps1`) on release: **PASS** (no obvious secret/path patterns found).
- Manual grep scan on release for: personal LAN IP, `.device-password.txt` filename references (expected in docs/ignore/scripts as local convention), `C:\Users\Sam`, `/mnt/c/Users/Sam`, private key headers: **PASS** (no real secrets/personal paths/IPs; only expected filename references).
- Confirmed no secret files copied: `.device-password.txt`, `connection.json`, `wifi-ip.txt`, logs, diagnostics, images, keys: **PASS**.

## Residual risks / notes

- Password-file auth still exists for local compatibility (Daisy workflow). It is opt-in and requires a local file; docs recommend agent/key auth.
- SSH host key checking is disabled by default for USB-gadget/local convenience (matches original behavior). Can be tightened by config (`ssh.strictHostKeyChecking`); document for users.
- Service restart over SSH uses `sudo -S` when password-file auth is used; password is read from local file and piped, not logged. Prefer key+passwordless sudo/agent-based workflows where possible.
- The scan script is pattern-based and not a substitute for manual review.
- No dynamic test was run against a real device (no device connected/approved).

## Publish decision

Release directory is clean of discovered secrets/personal artifacts. **Safe to publish after your final review and explicit approval.**
