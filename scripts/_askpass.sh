#!/bin/bash
# Generic SSH askpass helper for SSH Mobile Control Center.
# Reads a local password file and prints it to stdout (used by SSH_ASKPASS).
# Do NOT commit real password files.
set -euo pipefail
if [ -n "${SMCC_PASSWORD_FILE:-}" ] && [ -f "${SMCC_PASSWORD_FILE}" ]; then
  tr -d '\r\n' < "${SMCC_PASSWORD_FILE}"
  exit 0
fi
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
if [ -f "${ROOT_DIR}/.device-password.txt" ]; then
  tr -d '\r\n' < "${ROOT_DIR}/.device-password.txt"
  exit 0
fi
exit 1
