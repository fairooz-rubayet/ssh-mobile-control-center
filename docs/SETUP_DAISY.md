# Daisy Setup (Xiaomi Mi A2 Lite / postmarketOS)

This is the original tested profile preserved by SSH Mobile Control Center.

## Device

- Xiaomi Mi A2 Lite (`daisy`, MSM8953)
- postmarketOS
- SSH user: `user` (default in this setup)
- USB gadget networking (USB mode) or Wi-Fi LAN (Wi-Fi mode)
- WayVNC on device localhost (`127.0.0.1:5901`)

## Windows prerequisites

- Node.js
- WSL2
- `usbipd-win` (USB mode)
- OpenSSH client (Windows)

## Config

Copy `config.example.json` to `config.json` and use:

```json
{
  "device": { "name": "Daisy", "profile": "daisy-postmarketos", "transport": "usb-wsl" },
  "ssh": { "host": "172.16.42.1", "port": 22, "user": "user", "authMode": "password-file", "passwordFile": ".device-password.txt" },
  "remoteDesktop": { "enabled": true, "type": "vnc", "remoteHost": "127.0.0.1", "remotePort": 5901, "localPort": 5901, "webPort": 6080 },
  "usb": { "expectedVidPid": "18d1:d001", "fastbootVidPid": "18d1:d00d", "network": { "hostIp": "172.16.42.2", "phoneIp": "172.16.42.1", "cidr": 24 } }
}
```

For Wi-Fi mode, set:

- `device.transport` to `wifi`
- `ssh.host` to the phone's Wi-Fi IP
- keep remote desktop enabled only if WayVNC is running

## Start

```powershell
cd control-center
npm install
npm run start:web
```

Or use `Start Control Center.bat`.

## Notes

- USB mode may require UAC for `usbipd` bind.
- Do not commit `.device-password.txt` or `config.json`.
- The Daisy-specific defaults are preserved for compatibility, but the generic config is the preferred interface.
