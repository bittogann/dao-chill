#!/usr/bin/env bash
# Chạy TRÊN MÁY CHỦ để lấy bản mới nhất từ git và khởi động lại game.
# Dữ liệu người chơi nằm trong volume Docker nên không bị mất. Máy chủ tự sao lưu lúc tắt.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f deploy/.env ] || { echo "Thiếu deploy/.env (xem deploy/HUONG-DAN-MIEN-PHI.md)"; exit 1; }
echo "Bản đang chạy: $(git describe --tags --always)"
git pull --ff-only
echo "Bản mới:       $(git describe --tags --always)"
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build
DOMAIN=$(grep -E '^DOMAIN=' deploy/.env | cut -d= -f2- | tr -d '"')
for i in 1 2 3 4 5 6; do
  sleep 5
  if curl -fsS "https://$DOMAIN/healthz" >/dev/null 2>&1; then echo "OK: https://$DOMAIN đang chạy bản $(git describe --tags --always)"; exit 0; fi
done
echo "Chưa thấy /healthz trả lời. Xem log: docker compose -f deploy/docker-compose.yml logs --tail 50 game"
exit 1
