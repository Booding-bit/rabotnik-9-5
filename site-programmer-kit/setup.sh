#!/usr/bin/env bash
# Подготовка примеров после копирования папки: зависимости, ссылки на three, тестовые ролики и модели.
# Нужны: node 18+ и npm, ffmpeg (libwebp, libx264, libsvtav1), python3 с Pillow и numpy, Playwright с Chromium.
# В облачной среде Claude Code Playwright уже стоит — его не ставить. На своём компьютере один раз:
#   npm i -g playwright@1.63.0 && npx playwright install chromium
set -euo pipefail
cd "$(dirname "$0")"
npm install --no-audit --no-fund
(cd three && npm install --no-audit --no-fund)
mkdir -p three/public/vendor three/from-recipe/vendor
ln -sfn ../../../node_modules/three three/public/vendor/three
ln -sfn ../../../node_modules/three three/from-recipe/vendor/three
ln -sfn ../../node_modules/three/examples/jsm/libs/draco/gltf three/public/draco
(cd three && node make-models.mjs && node pipeline.mjs)
bash frames/build.sh
bash frames/from-recipe/build.sh
bash video/build.sh
echo "Готово. Как смотреть и проверять — README.md"
