#!/usr/bin/env bash
# Начало работы треда: своя ветка и своя рабочая копия (git worktree) от свежего main.
# Использование: scripts/thread-start.sh <короткое-имя-треда>
# Пример:        scripts/thread-start.sh pinterest-referensy
set -euo pipefail
slug="${1:?Укажи короткое имя треда латиницей, например pinterest-referensy}"
[[ "$slug" =~ ^[a-z0-9][a-z0-9-]*$ ]] || { echo "Имя только из a-z, 0-9 и дефиса"; exit 1; }
root="$(git rev-parse --show-toplevel)"
cd "$root"
branch="thread/$slug"
dir="$root/.worktrees/$slug"
git fetch origin main
if [ -d "$dir" ]; then
  echo "Рабочая копия уже есть: $dir (ветка $(git -C "$dir" branch --show-current))"
  exit 0
fi
if git show-ref --verify --quiet "refs/remotes/origin/$branch"; then
  git worktree add "$dir" -B "$branch" "origin/$branch"   # тред продолжает начатую ветку
else
  git worktree add "$dir" -b "$branch" origin/main
fi
echo "Готово. Работай в: $dir"
echo "Ветка: $branch. Коммить часто, пушь: git -C \"$dir\" push -u origin $branch"
