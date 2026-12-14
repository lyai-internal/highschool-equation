#!/bin/bash
# Vung supervisor: giữ backend LLM vung.daydemy.com sống trên VM.
# Mỗi 60s kiểm tra local /vung/health; chết thì khởi động lại.
# Đơn vị systemd canonical: server/vung-backend.service.
set -u
# Đăng nhập Tinker lưu ở ~/.tinker của hatch; service chạy HOME=/root
# thì helper Inkling không thấy khóa. Ép HOME về /home/hatch.
export HOME=/home/hatch
BASE=/home/hatch/workspace/highschool-equation
LOG="$BASE/server/logs/supervisor.log"
mkdir -p "$BASE/server/logs"
if [ -z "${https_proxy:-}" ] && [ -f /etc/environment ]; then
  while IFS='=' read -r k v; do
    case "$k" in https_proxy|HTTPS_PROXY|http_proxy|HTTP_PROXY|all_proxy|ALL_PROXY|no_proxy|NO_PROXY|SSL_CERT_FILE|REQUESTS_CA_BUNDLE|CURL_CA_BUNDLE|NODE_EXTRA_CA_CERTS) export "$k=$v";; esac
  done < /etc/environment
fi
say() { echo "$(date '+%F %T') $*" >> "$LOG"; }
healthy() {
  curl -s -m 5 -A "Mozilla/5.0" http://127.0.0.1:8910/vung/health 2>/dev/null | grep -q '"ok":true'
}
while true; do
  if ! healthy; then
    say "backend khong khoe, khoi dong lai"
    pkill -f "vung-server.mjs" 2>/dev/null
    sleep 1
    (cd "$BASE" && setsid nohup node server/vung-server.mjs >> "$BASE/server/logs/server.log" 2>&1 < /dev/null &)
    sleep 3
    if healthy; then say "backend da len"; else say "backend van chua len, thu lai sau 60s"; fi
  fi
  sleep 60
done
