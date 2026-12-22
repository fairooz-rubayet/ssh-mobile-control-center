# Contributing

Thanks for your interest in SSH Mobile Control Center.

## Principles

- Preserve working functionality.
- Prefer small, testable changes over rewrites.
- Do not add device-specific hacks to the generic core.
- Do not commit secrets, personal paths, diagnostics, or device images.

## Development setup

1. Install Node.js 18+ (Node 20+ recommended).
2. Install dependencies:

```powershell
cd control-center
npm install
```

3. Copy `config.example.json` to `config.json` and edit for your local device.
4. Start the app:

```powershell
npm run start:web
```

## Adding a device profile

1. Create `profiles/<profile-name>/profile.json`.
2. Add `profiles/<profile-name>/README.md` with tested hardware/OS, transport, and caveats.
3. Keep profile defaults out of the generic core unless they are truly generic.
4. Do not claim support for untested devices.

## Adding a transport

- Keep transport logic in `control-center/src/lib/connection.js` (or a clearly separated module).
- Prefer config-driven behavior.
- Handle missing tools with actionable error messages.
- Do not silently change system networking settings outside the documented scope.

## Security

- Never commit passwords, private keys, tokens, or personal configs.
- Use SSH agent or key auth where possible.
- Run the local secret scan before opening a PR/release:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/scan-secrets.ps1
```

## Tests

Before submitting:

```powershell
node --check control-center/src/main.js
node --check control-center/src/server.js
node --check control-center/src/lib/config.js
node --check control-center/src/lib/connection.js
node --check control-center/src/lib/monitor.js
node --check control-center/src/lib/bridge.js
node --check control-center/src/lib/exec.js
```
