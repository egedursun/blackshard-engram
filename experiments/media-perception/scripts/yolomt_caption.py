import argparse
import json
import sys
import time
from pathlib import Path

import torch

sys.path.insert(0, str(Path(sys.argv[0]).resolve().parent))
from yolomt.model import folder_of, load_folder, read_config, write
from yolomt_frames import frames_of

parser = argparse.ArgumentParser()
parser.add_argument("--video", type=Path, required=True)
parser.add_argument("--device", default="cpu")
parser.add_argument("--stride", type=int, default=1)
parser.add_argument("--lookback", type=int, default=16)
parser.add_argument("--batch", type=int, default=1)
parser.add_argument("--limit", type=int, default=0)
parser.add_argument("--out", type=Path, required=True)
args = parser.parse_args()

t0 = time.time()
folder = folder_of("Nessim/YoloMT")
config = read_config(folder)
student = load_folder(folder, dtype=torch.bfloat16).to(args.device).eval()
t_load = time.time() - t0
t1 = time.time()
frames, media_seconds = frames_of(args.video)
t_decode = time.time() - t1
seconds = [t for t in range(len(frames)) if (t + 1) % args.stride == 0 or args.stride == 1]
if not seconds or seconds[-1] != len(frames) - 1:
    seconds.append(len(frames) - 1)
if args.limit:
    seconds = seconds[: args.limit]
rows, per = [], []
for t in seconds:
    loops = min(args.lookback, t)
    pasts = frames[t - loops:t].flip(0).unsqueeze(0)
    s = time.time()
    with torch.autocast(torch.device(args.device).type, dtype=torch.bfloat16):
        text = write(student, frames[[t]].to(args.device), pasts.to(args.device), loops=loops, max_new=config.max_new)[0]
    per.append(time.time() - s)
    rows.append({"window_start_ms": max(0, t - loops) * 1000, "window_end_ms": int(min(media_seconds, t + 1) * 1000), "caption": text})
args.out.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
print(json.dumps({"device": args.device, "video_seconds": round(media_seconds, 2), "frames": len(frames), "captions": len(rows), "stride": args.stride, "lookback": args.lookback,
                  "load_s": round(t_load, 1), "decode_s": round(t_decode, 1), "first_caption_s": round(per[0], 2) if per else None,
                  "mean_caption_s": round(sum(per[1:]) / max(1, len(per) - 1), 2) if len(per) > 1 else None, "total_caption_s": round(sum(per), 1)}))
