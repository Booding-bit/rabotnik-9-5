#!/usr/bin/env bash
# Assets made ONLY with the commands from the recipe text (sections 2, 3 and the loop from section 5).
# Run from this folder: bash build.sh   (needs ffmpeg with libwebp and libx264)
set -euo pipefail
cd "$(dirname "$0")"
[ -e in.mp4 ] || ln -s ../src/in.mp4 in.mp4
[ -e head.mp4 ] || ln -s ../src/head.mp4 head.mp4
rm -rf frames frames-m head loop.mp4 _shots
T0=$(date +%s)
# 2. landscape set (verbatim)
mkdir -p frames && ffmpeg -v error -i in.mp4 -vf "fps=24,scale=1600:-2,format=bgra" -c:v libwebp -quality 75 -start_number 0 frames/%04d.webp
# 2. portrait set: "same command" with the other -vf
mkdir -p frames-m && ffmpeg -v error -i in.mp4 -vf "fps=24,scale=-2:1280,crop=720:1280,format=bgra" -c:v libwebp -quality 75 -start_number 0 frames-m/%04d.webp
# 3. head: "command of 2, but fps=72/duration and width ~2x the character" (3 s clip, character shown at 300 px)
mkdir -p head && ffmpeg -v error -i head.mp4 -vf "fps=72/3,scale=600:-2,format=bgra" -c:v libwebp -quality 75 -start_number 0 head/%04d.webp
# 2. first-screen loop: "first 1-2 s of the source, forward-backward (section 5)"
ffmpeg -v error -t 2 -i in.mp4 -filter_complex "[0:v]reverse[r];[0:v][r]concat=n=2:v=1:a=0" -an loop.mp4
# test fixture: a 360-degree turn that starts facing the viewer (second half + first half of head.mp4),
# cut into frames with the same section-3 command; left/front/right are 54/0/18 there (wraps around 0)
rm -rf head-ff head-ff.mp4
ffmpeg -v error -i head.mp4 -filter_complex "[0:v]trim=start_frame=36,setpts=PTS-STARTPTS[a];[0:v]trim=end_frame=36,setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1:a=0" -c:v libx264 -pix_fmt yuv420p -color_primaries bt709 -color_trc bt709 -colorspace bt709 head-ff.mp4
mkdir -p head-ff && ffmpeg -v error -i head-ff.mp4 -vf "fps=72/3,scale=600:-2,format=bgra" -c:v libwebp -quality 75 -start_number 0 head-ff/%04d.webp
echo "built in $(( $(date +%s) - T0 )) s"
for d in frames frames-m head head-ff; do echo "$d: $(ls $d | wc -l) files, first $(ls $d | head -1), last $(ls $d | tail -1), $(du -sk $d | cut -f1) KB"; done
ffprobe -v error -show_entries stream=width,height,nb_frames,duration,color_space,color_primaries,color_transfer -of compact loop.mp4
ls -la loop.mp4
