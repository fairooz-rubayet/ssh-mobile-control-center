#!/bin/bash
# Configure USB gadget network interface inside WSL2.
# Defaults match the original Daisy/postmarketOS USB gadget setup.
set -e
HOST_IP="${HOST_IP:-172.16.42.2}"
CIDR="${CIDR:-24}"
IF="${USB_IF:-$(ip -o link show | awk -F': ' '/enx|usb/{print $2; exit}')}"
if [ -z "$IF" ]; then echo NO_USB_IF; exit 1; fi
ip link set "$IF" up 2>/dev/null || true
ip addr replace "$HOST_IP/$CIDR" dev "$IF" 2>/dev/null || true
echo "IF=$IF"
ip -br addr show "$IF" 2>/dev/null || true
