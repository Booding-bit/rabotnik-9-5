# Usage: python3 -I ids.py FILE  -> JSON {w,h,ids:[...],pts:[...],audio:bool,codec,pix_fmt}
# Decodes every frame (no dup/drop: -fps_mode passthrough) and reads the 10-bit cell code.
import json, subprocess, sys
f = sys.argv[1]
pr = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-of", "json", f],
                               capture_output=True, text=True, check=True).stdout)
v = [s for s in pr["streams"] if s["codec_type"] == "video"][0]
w, h = int(v["width"]), int(v["height"])
pts = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                      "frame=pts_time", "-of", "csv=p=0", f], capture_output=True, text=True, check=True).stdout.split()
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-map", "0:v:0", "-fps_mode", "passthrough",
                      "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True, check=True).stdout
n = len(raw) // (w * h)
ids = []
for i in range(n):
    base = i * w * h
    val = 0
    for k in range(10):
        x, y = 8 + 56 * k + 24, 8 + 24
        if raw[base + y * w + x] > 128:
            val |= 1 << k
    ids.append(val)
print(json.dumps({"w": w, "h": h, "codec": v["codec_name"], "profile": v.get("profile"), "pix_fmt": v.get("pix_fmt"),
                  "r_frame_rate": v.get("r_frame_rate"), "avg_frame_rate": v.get("avg_frame_rate"),
                  "audio": any(s["codec_type"] == "audio" for s in pr["streams"]),
                  "ids": ids, "pts": [float(p.strip(",")) for p in pts if p.strip(",") not in ("", "N/A")]}))
