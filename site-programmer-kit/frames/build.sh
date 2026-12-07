#!/usr/bin/env bash
# Собирает все материалы демо из синтетических исходников.
# Запуск: bash build.sh   (нужны ffmpeg с libwebp/libx264, python3 + PIL + numpy)
set -euo pipefail
cd "$(dirname "$0")"

# 1) Исходники: 6 с, 24 fps, 1920x1080 H.264 (BT.709) со звуком + ролик поворота головы 360°
mkdir -p src
if [ ! -f src/in.mp4 ]; then
  python3 -I tools/gen_src.py scroll | ffmpeg -hide_banner -loglevel error -y \
    -f rawvideo -pix_fmt rgb24 -s 1920x1080 -r 24 -i - -f lavfi -i "sine=frequency=440:duration=6" \
    -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -preset medium -crf 18 \
    -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
    -c:a aac -b:a 96k -shortest -movflags +faststart src/in.mp4
fi
if [ ! -f src/head.mp4 ]; then
  python3 -I tools/gen_src.py head | ffmpeg -hide_banner -loglevel error -y \
    -f rawvideo -pix_fmt rgb24 -s 720x720 -r 24 -i - \
    -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -preset medium -crf 18 \
    -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -movflags +faststart src/head.mp4
fi

# 2) Кадры буквально командой из текущего рецепта (для сравнения)
rm -rf asis/frames && mkdir -p asis/frames
( cd asis && ffmpeg -hide_banner -loglevel error -y -i ../src/in.mp4 \
    -vf "fps=24,scale=1600:-2" -c:v libwebp -quality 75 frames/%04d.webp )

# 3) Исправленные наборы: нумерация с 0, цвет через RGB (format=bgra)
rm -rf site/frames site/frames-m site/head && mkdir -p site/frames site/frames-m site/head
ffmpeg -hide_banner -loglevel error -y -i src/in.mp4 \
  -vf "fps=24,scale=1600:-2,format=bgra" -c:v libwebp -quality 75 -start_number 0 site/frames/%04d.webp &
# телефон: вертикальный кроп по центру 720x1280
ffmpeg -hide_banner -loglevel error -y -i src/in.mp4 \
  -vf "fps=24,scale=-2:1280,crop=720:1280,format=bgra" -c:v libwebp -quality 75 -start_number 0 site/frames-m/%04d.webp &
# персонаж: 72 кадра на 360°, 600 px
ffmpeg -hide_banner -loglevel error -y -i src/head.mp4 \
  -vf "fps=24,scale=600:-2,format=bgra" -c:v libwebp -quality 75 -start_number 0 site/head/%04d.webp &
wait

# 4) Петля первого экрана: первая секунда вперёд + назад, начинается и кончается кадром 0
ffmpeg -hide_banner -loglevel error -y -i src/in.mp4 -filter_complex \
  "[0:v]trim=end_frame=24,setpts=PTS-STARTPTS,scale=1600:-2,split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1:a=0[v]" \
  -map "[v]" -an -c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p -movflags +faststart site/hero.mp4
cp site/hero.mp4 asis/hero.mp4   # та же петля для страницы «как написано»

echo "asis/frames: $(ls asis/frames | wc -l) files, $(du -sb asis/frames | cut -f1) B"
for d in site/frames site/frames-m site/head; do echo "$d: $(ls $d | wc -l) files, $(du -sb $d | cut -f1) B"; done
ls -l site/hero.mp4
