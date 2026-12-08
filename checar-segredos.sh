#!/usr/bin/env bash
# Roda antes de cada push. Procura segredos no que vai subir (commits ainda não enviados + árvore).
# Uso: ./checar-segredos.sh [ref-remota]   (padrão: tudo, se o remoto ainda não existe)
set -euo pipefail
cd "$(dirname "$0")"
REMOTO="${1:-}"
if [ -n "$REMOTO" ] && git rev-parse -q --verify "$REMOTO" >/dev/null; then
  CONTEUDO=$(git log -p "$REMOTO"..HEAD; git grep -I -h -e . HEAD -- . || true)
else
  CONTEUDO=$(git log -p --all; git grep -I -h -e . HEAD -- . || true)
fi
ACHOU=0
checar() { # $1 = rótulo, $2 = regex
  if printf '%s' "$CONTEUDO" | grep -E -q -- "$2"; then echo "ACHEI: $1"; ACHOU=1; fi
}
checar "chave Anthropic (sk-ant-)" 'sk-ant-[A-Za-z0-9_-]{10,}'
checar "chave Google (AIza)" 'AIza[0-9A-Za-z_-]{30,}'
checar "chave Groq (gsk_)" 'gsk_[A-Za-z0-9]{20,}'
checar "Bearer com token literal" 'Bearer [A-Za-z0-9_.-]{24,}'
checar "token de aluno (pda_...)" 'pda_[A-Za-z0-9_-]{30,}'
checar "e-mail" '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.(com|br|dev|io|net|org)\b'
# account id e e-mail da conta Cloudflare: lidos na hora do wrangler, nunca gravados aqui
CF=$(cd proxy && npx wrangler whoami 2>/dev/null || true)
CF_ID=$(printf '%s' "$CF" | grep -Eo '[0-9a-f]{32}' | head -1 || true)
CF_MAIL=$(printf '%s' "$CF" | grep -Eo '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+' | head -1 || true)
[ -n "$CF_ID" ] && checar "account id Cloudflare" "$CF_ID"
[ -n "$CF_MAIL" ] && checar "e-mail da conta Cloudflare" "$CF_MAIL"
checar "palavra account_id" 'account_id'
if [ -f proxy/tokens-alunos.csv ]; then
  while IFS=, read -r _ tok; do
    [ "$tok" = "token" ] && continue
    if printf '%s' "$CONTEUDO" | grep -F -q -- "$tok"; then echo "ACHEI: token do CSV"; ACHOU=1; break; fi
  done < proxy/tokens-alunos.csv
fi
if [ "$ACHOU" = 1 ]; then echo "ABORTADO: segredo no diff"; exit 1; fi
echo "ok: nenhum segredo encontrado"
