#!/usr/bin/env bash
# Prepara el repositorio y lo empuja a GitHub.
#
#   bash tools/setup-github.sh
#
# Requisitos: git y credenciales de GitHub configuradas (gh auth login o un token).
set -euo pipefail

REPO_URL="https://github.com/MREugeneJ7/Arena-Personal-Rank.git"

cd "$(dirname "$0")/.."

if [ ! -d .git ]; then
  git init -q
  git branch -M main 2>/dev/null || true
  echo "▸ repositorio git inicializado"
fi

git add -A
if ! git diff --cached --quiet; then
  git -c user.name="${GIT_AUTHOR_NAME:-MREugeneJ7}" \
      -c user.email="${GIT_AUTHOR_EMAIL:-arena-personal-rank@inbox.00000.fyi}" \
      commit -q -m "feat: Arena Personal Rank v$(node -p "require('./manifest.json').version")" || true
  echo "▸ commit creado"
else
  echo "▸ nada que commitear"
fi

if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$REPO_URL"
else
  git remote add origin "$REPO_URL"
fi
echo "▸ remoto: $REPO_URL"

echo
echo "Siguiente paso (manual, necesita tus credenciales):"
echo "  git push -u origin main"
echo
echo "Después, en GitHub → Settings:"
echo "  • Secrets → Actions → AMO_JWT_ISSUER, AMO_JWT_SECRET"
echo "  • Pages → Source: GitHub Actions (para publicar la demo)"
echo "  • Topics sugeridos: firefox-extension, webextension, leaderboard, elo, arena-ai"
