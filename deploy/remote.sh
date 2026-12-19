#!/usr/bin/env bash
# Roda NA VPS (chamado pelo deploy/deploy.sh). Uso: remote.sh <tarball> <rev>
set -euo pipefail

TARBALL="$1"
REV="${2:-manual}"
BASE=/root/brixly-lojas
APP="$BASE/app"
SHARED="$BASE/shared"
RELEASES="$BASE/releases"
BACKUPS=/root/backups
PM2_NAME=brixly-lojas
PM2_WORKER=brixly-lojas-worker
MEDIA=/var/www/brixly-lojas-media
PORT=8910
KEEP=3
TS="$(date +%Y%m%d-%H%M%S)"
REL="$RELEASES/$TS-$REV"

log() { printf '\033[1;35m[deploy]\033[0m %s\n' "$*"; }

mkdir -p "$SHARED" "$RELEASES" "$BACKUPS" "$MEDIA"
# Fotos das lojas (servidas pelo nginx em /media/).
chmod 755 "$MEDIA"

# 1) Layout antigo (app/ era uma pasta comum): vira a primeira release e app/ passa a ser um link.
if [ -d "$APP" ] && [ ! -L "$APP" ]; then
  log "Convertendo app/ para o layout de releases…"
  [ -f "$SHARED/.env" ] || cp -p "$APP/.env" "$SHARED/.env"
  mv "$APP" "$RELEASES/00000000-000000-inicial"
  rm -f "$RELEASES/00000000-000000-inicial/.env"
  ln -s "$SHARED/.env" "$RELEASES/00000000-000000-inicial/.env"
  ln -sfn "$RELEASES/00000000-000000-inicial" "$APP"
fi
PREV="$(readlink -f "$APP" || true)"

# 2) Segredos que precisam existir (gerados aqui, nunca impressos).
chmod 600 "$SHARED/.env"
if ! grep -q '^ENCRYPTION_KEY=.\+' "$SHARED/.env"; then
  log "Gerando ENCRYPTION_KEY no .env…"
  sed -i '/^ENCRYPTION_KEY=/d' "$SHARED/.env"
  echo "ENCRYPTION_KEY=$(openssl rand -base64 32)" >> "$SHARED/.env"
fi

# 3) Release nova (a versão no ar continua rodando enquanto isso).
log "Montando $REL"
mkdir -p "$REL"
tar -xzf "$TARBALL" -C "$REL"
ln -s "$SHARED/.env" "$REL/.env"
cd "$REL"
set -a; . ./.env; set +a

if [ -n "$PREV" ] && [ -d "$PREV/node_modules" ] && cmp -s "$PREV/package-lock.json" "$REL/package-lock.json"; then
  log "Dependências iguais: reaproveitando node_modules"
  cp -al "$PREV/node_modules" "$REL/node_modules"
  # O prisma generate reescreve o cliente: cópia real para não mexer nos arquivos da versão no ar.
  rm -rf "$REL/node_modules/.prisma" && cp -a "$PREV/node_modules/.prisma" "$REL/node_modules/.prisma" 2>/dev/null || true
else
  log "Instalando dependências…"
  npm ci --include=dev --no-audit --no-fund --loglevel=error
fi

log "Compilando…"
npm run build >"$REL/build.log" 2>&1 || { tail -40 "$REL/build.log"; log "Build falhou — a versão no ar não foi alterada."; rm -rf "$REL"; exit 1; }

# 3b) Fuso do banco: o usuário do app SEMPRE em UTC (as colunas de data são "sem fuso" e guardam UTC; em
#     America/Sao_Paulo a fila de tarefas via tudo 3 h no futuro). O código também converte explicitamente.
psql "${DATABASE_URL%%\?*}" -qtAc "ALTER ROLE CURRENT_USER SET timezone TO 'UTC'" >/dev/null
TZDB="$(psql "${DATABASE_URL%%\?*}" -qtAc "SHOW timezone")"
[ "$TZDB" = "UTC" ] || { log "TimeZone do banco não é UTC ($TZDB) — abortando."; rm -rf "$REL"; exit 1; }

# 4) Migrações: backup antes, só quando há pendências.
if ! npx prisma migrate status >/dev/null 2>&1; then
  DUMP="$BACKUPS/brixly_lojas-$TS.sql.gz"
  log "Migrações pendentes: backup em $DUMP"
  pg_dump --no-owner "${DATABASE_URL%%\?*}" | gzip > "$DUMP"
  [ -s "$DUMP" ] || { log "Backup vazio — abortando."; exit 1; }
  npx prisma migrate deploy
else
  log "Banco em dia (sem migrações)."
fi

# 5) Troca atômica do link e restart.
log "Publicando…"
ln -sfn "$REL" "$BASE/app.next" && mv -T "$BASE/app.next" "$APP"
if pm2 describe "$PM2_NAME" >/dev/null 2>&1; then
  pm2 restart "$PM2_NAME" --update-env >/dev/null
else
  pm2 start npm --name "$PM2_NAME" --cwd "$APP" -- start >/dev/null
fi
# Worker de tarefas (sincronização do fornecedor, status dos pedidos).
if pm2 describe "$PM2_WORKER" >/dev/null 2>&1; then
  pm2 restart "$PM2_WORKER" --update-env >/dev/null
else
  pm2 start "$APP/dist/worker.js" --name "$PM2_WORKER" --cwd "$APP" --node-args="--conditions=react-server" >/dev/null
fi
pm2 save >/dev/null 2>&1 || true

# 6) Verificação; se não subir, volta para a anterior.
ok=0
for i in $(seq 1 30); do
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/entrar" || true)"
  if [ "$code" = "200" ] || [ "$code" = "307" ]; then ok=1; break; fi
  sleep 1
done
if [ "$ok" != 1 ]; then
  log "Nova versão não respondeu — voltando para $PREV"
  if [ -n "$PREV" ]; then ln -sfn "$PREV" "$BASE/app.next" && mv -T "$BASE/app.next" "$APP"; pm2 restart "$PM2_NAME" --update-env >/dev/null; pm2 restart "$PM2_WORKER" --update-env >/dev/null 2>&1 || true; fi
  exit 1
fi

# 7) Limpeza: mantém as $KEEP releases mais novas (e a anterior para rollback rápido).
ls -1d "$RELEASES"/*/ 2>/dev/null | sort | head -n -"$KEEP" | while read -r d; do
  d="${d%/}"
  [ "$(readlink -f "$APP")" = "$d" ] || rm -rf "$d"
done
rm -f "$TARBALL"
log "No ar: $REV ($REL)"
