#!/bin/bash
# Generic VNC SSH tunnel launcher (Wi-Fi/direct). Prefers env/config values.
# Password-file mode: reads a local password file via a temporary askpass script (random name, cleaned up).
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
SSH_HOST="${SMCC_SSH_HOST:-${SSH_HOST:-}}"
if [ -z "$SSH_HOST" ] && [ -f "$ROOT_DIR/wifi-ip.txt" ]; then
  SSH_HOST=$(tr -d '\r\n' < "$ROOT_DIR/wifi-ip.txt")
fi
SSH_PORT="${SSH_PORT:-22}"
SSH_USER="${SSH_USER:-user}"
LOCAL_PORT="${LOCAL_VNC_PORT:-5901}"
REMOTE_HOST="${VNC_REMOTE_HOST:-127.0.0.1}"
REMOTE_PORT="${VNC_REMOTE_PORT:-5901}"
PASS_FILE="${SMCC_PASSWORD_FILE:-$ROOT_DIR/.device-password.txt}"
if [ -z "$SSH_HOST" ]; then echo "No SSH host configured" >&2; exit 1; fi
ASKPASS="$(mktemp -t smcc-askpass.XXXXXX)"
cleanup() { rm -f "$ASKPASS"; }
trap cleanup EXIT
export SSH_ASKPASS_REQUIRE=force
export SSH_ASKPASS="$ASKPASS"
export DISPLAY=:0
cat > "$ASKPASS" <<SH
#!/bin/bash
tr -d '\r\n' < "$PASS_FILE"
SH
chmod 700 "$ASKPASS"
exec setsid -w ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o PreferredAuthentications=password -o PubkeyAuthentication=no -o ExitOnForwardFailure=yes -N -L "${LOCAL_PORT}:${REMOTE_HOST}:${REMOTE_PORT}" -p "$SSH_PORT" "$SSH_USER@$SSH_HOST"
