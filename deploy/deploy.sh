#!/usr/bin/env bash
# Publica o Brixly Lojas na VPS sem derrubar a versão no ar enquanto a nova compila.
#
#   bash deploy/deploy.sh            # publica o commit atual (HEAD)
#
# Como funciona: empacota o HEAD (git archive), envia, e na VPS o deploy/remote.sh monta uma
# release nova em /root/brixly-lojas/releases/<data>, instala, compila, faz backup do banco e
# aplica as migrações (só se houver pendentes), troca o link /root/brixly-lojas/app de forma
# atômica e reinicia o pm2. Se a compilação falhar, nada muda. Se a nova versão não responder,
# volta para a anterior sozinho.
set -euo pipefail

HOST="${DEPLOY_HOST:-root@SEU_SERVIDOR}"
KEY="${DEPLOY_KEY:-$HOME/.ssh/id_ed25519}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Há alterações não commitadas. Faça o commit antes (o deploy publica o HEAD)." >&2
  exit 1
fi

REV="$(git rev-parse --short HEAD)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
git archive --format=tar.gz -o "$TMP/release.tar.gz" HEAD
echo "→ Enviando $REV…"
scp -q -i "$KEY" "$TMP/release.tar.gz" "$HOST:/tmp/brixly-lojas-$REV.tar.gz"
scp -q -i "$KEY" deploy/remote.sh "$HOST:/tmp/brixly-lojas-remote.sh"
ssh -i "$KEY" "$HOST" "bash /tmp/brixly-lojas-remote.sh /tmp/brixly-lojas-$REV.tar.gz $REV"
