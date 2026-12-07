#!/usr/bin/env bash
# Сборка демо петли: синтетические ролики, команда из навыка как есть, исправленная петля, AV1 и постер.
set -euo pipefail
cd "$(dirname "$0")"
FONT=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
mkdir -p src asis/prores media

# Синтетический ролик: движущийся квадрат, крупный номер кадра и бит-код номера (8 клеток слева сверху, белая = 1)
mk() { # $1 = WxH, $2 = секунды, $3 = файл
  local BITS=""
  for k in 0 1 2 3 4 5 6 7; do BITS="$BITS,drawbox=x=$k*iw/32:y=0:w=iw/32:h=ih/18:color=white:t=fill:enable='mod(floor(n/$((1<<k))),2)'"; done
  ffmpeg -v error -y -f lavfi -i "testsrc2=s=$1:r=24:d=$2" -f lavfi -i "color=c=black:s=120x120:r=24:d=$2" -f lavfi -i "sine=f=440:d=$2" \
    -filter_complex "[0:v][1:v]overlay=x='(W-w)*n/($2*24-1)':y=H-200:eval=frame,drawbox=x=0:y=0:w=iw/4:h=ih/18:color=black:t=fill$BITS,drawtext=fontfile=$FONT:text='%{frame_num}':x=(w-tw)/2:y=(h-th)/2:fontsize=h/4:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=20[v]" \
    -map "[v]" -map 2:a -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -b:a 96k -shortest "$3"
}
[ -f src/clip-a.mp4 ] || mk 1280x720 4 src/clip-a.mp4     # (a) 4 с, 24 к/с, 1280x720 — 96 кадров
[ -f src/clip-b.mp4 ] || mk 1920x1080 10 src/clip-b.mp4   # (b) 10 с, 24 к/с, 1920x1080 — 240 кадров, для замера памяти

# 1) Команда из навыка ДОСЛОВНО
cp src/clip-a.mp4 asis/in.mp4
( cd asis && ffmpeg -y -v error -i in.mp4 -filter_complex "[0:v]reverse[r];[0:v][r]concat=n=2:v=1:a=0" -an loop.mp4 )
# та же команда на исходнике ProRes 422 (10 бит 4:2:2), как из монтажки
ffmpeg -y -v error -i src/clip-a.mp4 -c:v prores_ks -profile:v 3 -an asis/prores/in.mov
( cd asis/prores && ffmpeg -y -v error -i in.mov -filter_complex "[0:v]reverse[r];[0:v][r]concat=n=2:v=1:a=0" -an loop.mp4 && rm in.mov )

# 2) Исправленная петля — ровно те команды, что в рецепте
cp src/clip-a.mp4 media/in.mp4
(
  cd media
  ffmpeg -y -v error -i in.mp4 -filter_complex "[0:v]scale='trunc(min(iw,1920)/2)*2':-2,split[a][b];[b]trim=start_frame=1,reverse,trim=start_frame=1,setpts=PTS-STARTPTS[r];[a][r]concat" -an -fps_mode vfr -enc_time_base demux -c:v libx264 -pix_fmt yuv420p -movflags +faststart loop.mp4
  ffmpeg -y -v error -i loop.mp4 -enc_time_base demux -c:v libsvtav1 -crf 35 -preset 6 loop.webm 2>/dev/null
  ffmpeg -y -v error -i loop.mp4 -frames:v 1 poster.webp
  rm in.mp4
)
ls -la media asis asis/prores
