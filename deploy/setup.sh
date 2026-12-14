#!/usr/bin/env bash
# Provisiona a VM: swap, NGINX, PostgreSQL, Node.js, aplicação e cloudflared.
# Uso: sudo bash setup.sh   (executar dentro da pasta licencas/)
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
APP_DIR=/opt/licencas
SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)"

echo "== swap de 2 GB =="
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== pacotes =="
apt-get update -q
apt-get install -y -q nginx libnginx-mod-http-headers-more-filter postgresql ca-certificates curl gnupg
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -q nodejs
fi
if ! command -v cloudflared >/dev/null; then
  mkdir -p --mode=0755 /usr/share/keyrings
  curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg
  echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' > /etc/apt/sources.list.d/cloudflared.list
  apt-get update -q && apt-get install -y -q cloudflared
fi

echo "== banco de dados =="
if [ ! -f /root/.licencas_pg ]; then
  openssl rand -hex 24 > /root/.licencas_pg && chmod 600 /root/.licencas_pg
fi
PGPASS="$(cat /root/.licencas_pg)"
sudo -u postgres psql -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'licencas_app') THEN
    CREATE ROLE licencas_app LOGIN PASSWORD '${PGPASS}';
  ELSE
    ALTER ROLE licencas_app PASSWORD '${PGPASS}';
  END IF;
END \$\$;
SQL
sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='licencas'" | grep -q 1 || \
  sudo -u postgres createdb -O licencas_app licencas
PGPASSWORD="$PGPASS" psql -h 127.0.0.1 -U licencas_app -d licencas -v ON_ERROR_STOP=1 -q -f "$SRC_DIR/schema.sql"
PGPASSWORD="$PGPASS" psql -h 127.0.0.1 -U licencas_app -d licencas -q -f "$SRC_DIR/deploy/seed.sql" || true

echo "== aplicação =="
id licencas >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin licencas
mkdir -p "$APP_DIR"
cp -r "$SRC_DIR/server.js" "$SRC_DIR/package.json" "$SRC_DIR/public" "$SRC_DIR/deploy/definir-senha.js" "$APP_DIR/"
cd "$APP_DIR" && npm install --omit=dev --no-audit --no-fund -q
cat > "$APP_DIR/.env" <<ENV
PGHOST=127.0.0.1
PGDATABASE=licencas
PGUSER=licencas_app
PGPASSWORD=${PGPASS}
PORT=3000
ENV
chown -R root:licencas "$APP_DIR" && chmod 640 "$APP_DIR/.env" && chmod -R g-w,o-rwx "$APP_DIR"

cat > /etc/systemd/system/licencas.service <<'UNIT'
[Unit]
Description=CRUD de Licencas - MP Auditoria de Rede
After=network.target postgresql.service

[Service]
User=licencas
Group=licencas
WorkingDirectory=/opt/licencas
ExecStart=/usr/bin/node server.js
Restart=on-failure
Environment=NODE_ENV=production
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectControlGroups=true
RestrictSUIDSGID=true
MemoryMax=256M

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now licencas
systemctl restart licencas

echo "== nginx =="
if [ ! -f /root/.licencas_web ]; then
  openssl rand -base64 12 | tr -d '/+=' > /root/.licencas_web && chmod 600 /root/.licencas_web
fi
grep -q '^AUTH_HASH=' "$APP_DIR/.env" || node "$SRC_DIR/deploy/migrar-senha.js"
systemctl restart licencas
mkdir -p /var/www/licencas-erro && cp "$SRC_DIR/public/erro.html" /var/www/licencas-erro/
cp "$SRC_DIR/deploy/nginx.conf" /etc/nginx/sites-available/licencas
ln -sf /etc/nginx/sites-available/licencas /etc/nginx/sites-enabled/licencas
rm -f /etc/nginx/sites-enabled/default
sed -i 's/# server_tokens off;/server_tokens off;/' /etc/nginx/nginx.conf
nginx -t && systemctl restart nginx

sleep 2
echo "== verificação =="
WEBPASS="$(cat /root/.licencas_web)"
curl -s -o /dev/null -w 'sem senha: HTTP %{http_code}\n' http://127.0.0.1/
curl -s -u "professor:$WEBPASS" -o /dev/null -w 'com senha: HTTP %{http_code}\n' http://127.0.0.1/
curl -s -u "professor:$WEBPASS" http://127.0.0.1/api/licencas | head -c 160; echo
echo "Acesso web: usuario professor / senha $WEBPASS"
nginx -v; node -v; psql --version; cloudflared --version
echo "PRONTO"
