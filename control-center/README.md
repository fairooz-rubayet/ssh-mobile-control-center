# SSH Mobile Control Center (app)

This folder contains the Windows Control Center app (Node.js + Electron/web fallback).

## Run

```powershell
npm install
npm run start:web
```

- `npm run start:web` — web server mode (recommended fallback; opens browser app window)
- `npm start` — Electron mode (if Electron is installed)

## Config

The app reads `../config.json` (preferred) or legacy `../connection.json`.

See `../config.example.json`.

## Security

- Binds UI/bridge to `127.0.0.1`.
- Do not commit real configs/password files/keys.
- Prefer SSH agent/key auth over password files.
