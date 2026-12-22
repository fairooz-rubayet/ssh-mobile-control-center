#!/bin/bash
# Legacy Wi-Fi ping helper. Prefers SMCC_SSH_HOST, then wifi-ip.txt in project root.
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
IP="${SMCC_SSH_HOST:-}"
if [ -z "$IP" ] && [ -f "$ROOT_DIR/wifi-ip.txt" ]; then
  IP=$(tr -d '\r\n' < "$ROOT_DIR/wifi-ip.txt")
fi
PORT="${SSH_PORT:-22}"
if [ -z "$IP" ]; then echo PING_NO; exit 0; fi
timeout 6 bash -lc "cat < /dev/null > /dev/tcp/$IP/$PORT" >/dev/null 2>&1 && echo PING_OK || echo PING_NO
