#!/usr/bin/env bash
# Конец работы треда: подтянуть свежий main в ветку треда, проверить, слить в main.
# Использование: scripts/thread-finish.sh <короткое-имя-треда> [--merge]
#   без --merge: только подтягивает main в ветку и прогоняет тесты (безопасно, можно часто)
#   с --merge:   после зелёных тестов сливает ветку в main и пушит main
set -euo pipefail
slug="${1:?Укажи имя треда}"; mode="${2:-}"
root="$(git rev-parse --show-toplevel)"
dir="$root/.worktrees/$slug"; branch="thread/$slug"
[ -d "$dir" ] || dir="$root"   # в облачном треде рабочая копия может быть самим клоном
cd "$dir"
[ "$(git branch --show-current)" = "$branch" ] || { echo "Здесь не ветка $branch"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Есть незакоммиченные изменения, сначала закоммить"; exit 1; }
git fetch origin main
if ! git merge --no-edit origin/main; then
  echo
  echo "КОНФЛИКТ. Файлы:"; git diff --name-only --diff-filter=U
  echo "Claude разрешает конфликты по правилам из CLAUDE.md (раздел «Конфликты»), затем: git add ... && git commit --no-edit"
  echo "После этого запусти этот скрипт снова."
  exit 2
fi
# Проверки: тесты тех частей, что менялись относительно main
changed="$(git diff --name-only origin/main...HEAD)"
if grep -q '^vidpovid-banku/' <<<"$changed"; then
  (cd vidpovid-banku && npm test && npm run build)
fi
git push -u origin "$branch"
if [ "$mode" = "--merge" ]; then
  git fetch origin main
  git checkout --detach origin/main
  git merge --no-ff --no-edit "$branch" -m "Слияние треда $slug в main"
  git push origin HEAD:main
  git checkout "$branch"
  echo "Слито в main."
fi
