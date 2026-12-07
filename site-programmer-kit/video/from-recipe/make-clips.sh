#!/usr/bin/env bash
# Synthetic test clips. Every frame carries its index as a 10-bit code:
# 10 cells 48x48 px at y=8, x=8+56*k (k=0 is the lowest bit), white=1, black=0,
# plus the index as big text in the middle. Visible motion comes from testsrc2.
set -euo pipefail
mkdir -p "$(dirname "$0")/src"
cd "$(dirname "$0")/src"
F=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
code() { # $1 = font size
  local s="drawbox=x=0:y=0:w=576:h=64:color=black:t=fill"
  for k in $(seq 0 9); do
    s="$s,drawbox=x=$((8+56*k)):y=8:w=48:h=48:color=white:t=fill:enable='mod(floor(n/$((1<<k))),2)'"
  done
  echo "$s,drawtext=fontfile=$F:text='%{frame_num}':fontsize=$1:fontcolor=white:box=1:boxcolor=black@0.6:x=(w-tw)/2:y=(h-th)/2"
}
q="-hide_banner -loglevel error -y"
# a: main clip, 1280x720, 24 fps, 4 s = 96 frames
[ -f a.mp4 ] || ffmpeg $q -f lavfi -i testsrc2=size=1280x720:rate=24:duration=4 -vf "$(code 200)" -c:v libx264 -crf 16 -pix_fmt yuv420p a.mp4
# f25: 25 fps, 2 s = 50 frames
[ -f f25.mp4 ] || ffmpeg $q -f lavfi -i testsrc2=size=1280x720:rate=25:duration=2 -vf "$(code 200)" -c:v libx264 -crf 16 -pix_fmt yuv420p f25.mp4
# odd: 1279x719 (odd dimensions), 24 fps, 2 s = 48 frames, H.264 4:4:4 (4:2:0 cannot hold odd sizes)
[ -f odd.mp4 ] || ffmpeg $q -f lavfi -i testsrc2=size=1280x720:rate=24:duration=2 -vf "scale=1279:719,$(code 200)" -c:v libx264 -crf 16 -pix_fmt yuv444p odd.mp4
# audio: 24 fps, 2 s = 48 frames, with an AAC stereo track
[ -f audio.mp4 ] || ffmpeg $q -f lavfi -i testsrc2=size=1280x720:rate=24:duration=2 -f lavfi -i sine=frequency=440:duration=2 -vf "$(code 200)" -c:v libx264 -crf 16 -pix_fmt yuv420p -c:a aac -ac 2 -shortest audio.mp4
# vfr: phone-like, timescale 600, nominal 30 fps with +-3 tick jitter, frames 60..79 at 20 fps (low light), 120 frames
[ -f vfr.mp4 ] || ffmpeg $q -f lavfi -i testsrc2=size=1280x720:rate=30:duration=4 \
  -vf "$(code 200),settb=1/600,setpts='(if(lt(N,60),N*20,if(lt(N,80),1200+(N-60)*30,1800+(N-80)*20))+if(between(N,1,118),round(3*sin(N*1.7)),0))'" \
  -fps_mode passthrough -enc_time_base:v 1/600 -video_track_timescale 600 -c:v libx264 -crf 16 -pix_fmt yuv420p vfr.mp4
# big: 1920x1080, 24 fps, 10 s = 240 frames (memory test)
[ -f big.mp4 ] || ffmpeg $q -f lavfi -i testsrc2=size=1920x1080:rate=24:duration=10 -vf "$(code 300)" -c:v libx264 -crf 20 -preset veryfast -pix_fmt yuv420p big.mp4
# lastfirst: 49 frames = 0..47 then frame 0 again (a loop whose last frame equals the first)
[ -f lastfirst.mp4 ] || ffmpeg $q -i a.mp4 -filter_complex "[0:v]trim=end_frame=48[x];[0:v]trim=end_frame=1,setpts=PTS-STARTPTS[y];[x][y]concat" -c:v libx264 -crf 16 -pix_fmt yuv420p lastfirst.mp4
# full mode only (FULL=1): 4K 5 s (memory of reverse) and a 1 s 1080p60 AV1 clip (signals AV1 level 4.1)
if [ "${FULL:-0}" = 1 ]; then
  [ -f uhd.mp4 ] || ffmpeg $q -f lavfi -i testsrc2=size=3840x2160:rate=24:duration=5 -c:v libx264 -crf 22 -preset ultrafast -pix_fmt yuv420p uhd.mp4
  [ -f l60.webm ] || ffmpeg $q -f lavfi -i testsrc2=size=1920x1080:rate=60:duration=1 -c:v libsvtav1 -crf 35 -preset 10 l60.webm 2>/dev/null
fi
ls -la
