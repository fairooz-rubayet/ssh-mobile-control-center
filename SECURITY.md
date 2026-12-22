# Security Policy

## Supported versions

This project is currently in an initial public release state. Security fixes are handled on a best-effort basis.

## Reporting a vulnerability

Do **not** open a public issue with exploit details or secrets. If you find a security issue:

1. Describe the impact and reproduction steps.
2. Include affected files/versions.
3. Share privately with the maintainer/repository owner.

## Security model / recommendations

- The control center is intended for **local use** on a trusted machine.
- The HTTP UI binds to `127.0.0.1`.
- The VNC/noVNC bridge binds to `127.0.0.1`.
- VNC should remain bound to `127.0.0.1` on the device and be accessed only through an SSH tunnel.
- Do not expose VNC, the bridge, or the dashboard to the LAN/Internet.

## Host keys

SSH host-key verification is **on by default** (`ssh.strictHostKeyChecking: true`):
connections honor your `known_hosts` and fail if the device key is unknown or
changed. For first pairing you can either run one plain `ssh user@device`
session yourself to populate `known_hosts`, or temporarily set
`strictHostKeyChecking: false` for a device you own on a trusted USB/LAN link
(this disables verification entirely and discards host keys — do not leave it
on for Wi-Fi/shared networks).

## Credentials

Supported SSH authentication modes (preferred first):

1. SSH agent (`ssh.authMode: "agent"`)
2. SSH private key (`ssh.authMode: "key"`, local `keyPath`)
3. Local password file (`ssh.authMode: "password-file"`, local path; not committed)
4. Auto mode (uses key/password file if configured, otherwise agent)

Never commit:

- `.device-password.txt` or any password file
- SSH private keys (`id_*`, `*.pem`, `*.key`, `*.ppk`)
- `config.json` / `connection.json` with personal hosts
- logs/diagnostics containing sensitive data

## Secret scanning

Run before publishing:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/scan-secrets.ps1
```

The scan is a safety aid, not a guarantee. Review results manually.
