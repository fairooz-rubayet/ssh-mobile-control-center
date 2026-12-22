# Third-Party Notices

This project’s original source code is licensed under the MIT License (see `LICENSE`), except for third-party components listed below.

## noVNC (bundled in `control-center/src/renderer/novnc/`)

- Component: noVNC (including bundled RFB/decoder/input/util/vendor files under `control-center/src/renderer/novnc/lib/`)
- Upstream: https://github.com/novnc/noVNC
- License: Mozilla Public License 2.0 (MPL-2.0)
- License file: `control-center/src/renderer/novnc/LICENSE.txt`
- Copyright: noVNC Authors (see upstream project and source headers)

The MPL-2.0 license text is included as required. Source file headers within the noVNC directory retain their upstream notices.

## pako (bundled under `control-center/src/renderer/novnc/lib/vendor/pako/`)

- Component: pako
- Upstream: https://github.com/nodeca/pako
- License: MIT
- License file: `control-center/src/renderer/novnc/lib/vendor/pako/LICENSE`
- Copyright: (C) 2014-2017 Vitaly Puzrin and Andrey Tupitsin

## npm dependencies

Runtime/dev dependencies are declared in `control-center/package.json` and locked in `control-center/package-lock.json`. Their licenses are governed by their respective upstream packages; review `npm ls --all` / package metadata when redistributing builds.
