# Daisy (Xiaomi Mi A2 Lite) profile

This profile preserves the original Daisy Control setup for:

- Device: Xiaomi Mi A2 Lite (codename `daisy`, MSM8953)
- OS: postmarketOS
- Default transport: USB gadget networking via `usbipd-win` + WSL2
- Default USB IDs: `18d1:d001` (booted), `18d1:d00d` (fastboot)
- Default USB network: host `172.16.42.2`, phone `172.16.42.1`
- Default SSH user: `user`
- Default VNC: WayVNC on `127.0.0.1:5901` (tunneled over SSH)

## Notes

- Use SSH key auth when possible. Password-file auth is supported for local setups.
- Do not publish `.device-password.txt`, `config.json`, `wifi-ip.txt`, or diagnostics.
- The generic control center supports this device through `config.json` or the profile defaults.
- Wi-Fi mode works when the device is reachable over LAN; set `ssh.host` to the phone's Wi-Fi IP.

## Example config

```json
{
  "device": { "name": "Daisy", "profile": "daisy-postmarketos", "transport": "usb-wsl" },
  "ssh": { "host": "172.16.42.1", "port": 22, "user": "user", "authMode": "password-file", "passwordFile": ".device-password.txt" },
  "remoteDesktop": { "enabled": true, "type": "vnc", "remoteHost": "127.0.0.1", "remotePort": 5901, "localPort": 5901, "webPort": 6080 },
  "usb": { "expectedVidPid": "18d1:d001", "network": { "hostIp": "172.16.42.2", "phoneIp": "172.16.42.1", "cidr": 24 } }
}
```
