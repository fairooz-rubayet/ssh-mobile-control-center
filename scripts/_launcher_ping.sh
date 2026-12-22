#!/bin/bash
# Quick TCP/SSH reachability probe used by legacy USB flow.
HOST="${SSH_HOST:-172.16.42.1}"
PORT="${SSH_PORT:-22}"
timeout 3 bash -lc "cat < /dev/null > /dev/tcp/$HOST/$PORT" >/dev/null 2>&1 && echo PING_OK || echo PING_NO
