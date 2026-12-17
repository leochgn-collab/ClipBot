#!/usr/bin/env bash
# Installe Duel Foot comme service sur un Debian/Ubuntu (conteneur Proxmox).
# Usage (en root, dans le dossier où se trouve ce script, à côté de server.js) :
#   bash installer-serveur.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Lance ce script en root."; exit 1; }
SRC="$(cd "$(dirname "$0")" && pwd)"
[ -f "$SRC/server.js" ] || { echo "server.js introuvable à côté du script."; exit 1; }
DEST=/opt/duel-foot

read -rp "Pseudo TikTok (sans @) : " TT
read -rsp "Mot de passe de la page de gestion : " PW; echo
[ -n "$PW" ] || { echo "Mot de passe vide : refusé."; exit 1; }

apt-get update
apt-get install -y nodejs npm rsync
NV=$(node -p "process.versions.node.split('.')[0]")
[ "$NV" -ge 18 ] || { echo "Node $NV trop ancien (18 minimum)."; exit 1; }

id duelfoot >/dev/null 2>&1 || useradd --system --home "$DEST" --shell /usr/sbin/nologin duelfoot
mkdir -p "$DEST"
rsync -a --exclude node_modules --exclude reglages.json "$SRC/" "$DEST/"
cd "$DEST"
npm install --omit=dev
chown -R duelfoot:duelfoot "$DEST"

umask 077
printf 'TIKTOK_USER=%s\nADMIN_PASSWORD=%s\nPORT=8080\n' "$TT" "$PW" > /etc/duel-foot.env
chmod 600 /etc/duel-foot.env

cat > /etc/systemd/system/duel-foot.service <<UNIT
[Unit]
Description=Duel Foot (jeu live TikTok)
After=network-online.target
Wants=network-online.target

[Service]
User=duelfoot
WorkingDirectory=$DEST
EnvironmentFile=/etc/duel-foot.env
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now duel-foot
sleep 3
systemctl --no-pager --lines=8 status duel-foot || true
IP=$(hostname -I | awk '{print $1}')
echo
echo "Terminé. Test depuis ton réseau : http://$IP:8080"
echo "Logs en direct : journalctl -u duel-foot -f"
