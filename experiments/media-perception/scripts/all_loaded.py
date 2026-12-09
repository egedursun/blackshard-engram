import argparse
import json
import runpy
import sys
import time

parser = argparse.ArgumentParser()
parser.add_argument("--device", default="cpu")
parser.add_argument("--media", required=True)
parser.add_argument("--ffmpeg", required=True)
parser.add_argument("--ckpt", required=True)
parser.add_argument("--out", required=True)
args = parser.parse_args()
here = sys.argv[0].rsplit("/", 1)[0]
runs = [
    ("yolomt", f"{here}/yolomt_caption.py", ["--video", f"{args.media}/interview.mp4", "--device", args.device, "--stride", "16", "--limit", "2", "--out", f"{args.out}/all-yolo.jsonl"]),
    ("midashenglm", f"{here}/mdl_caption.py", ["--audio", f"{args.media}/doom-tongue.mp3", "--ffmpeg", args.ffmpeg, "--device", args.device, "--limit", "2", "--out", f"{args.out}/all-mdl.jsonl"]),
    ("lighthouse-video", f"{here}/lighthouse_search.py", ["--mode", "video", "--media", f"{args.media}/interview.mp4", "--ckpt", f"{args.ckpt}/clip_cg_detr_qvhighlight.ckpt", "--device", args.device, "--query", "a woman talking", "--out", f"{args.out}/all-lhv.json"]),
    ("lighthouse-audio", f"{here}/lighthouse_search.py", ["--mode", "audio", "--media", f"{args.media}/doom-tongue.mp3", "--ckpt", f"{args.ckpt}/clap_qd_detr_finetuned.ckpt", "--device", args.device, "--ffmpeg", args.ffmpeg, "--query", "a quiet piano passage", "--out", f"{args.out}/all-lha.json"]),
]
kept = []
for name, path, argv in runs:
    sys.argv = [path] + argv
    started = time.time()
    kept.append(runpy.run_path(path, run_name="__main__"))
    print(json.dumps({"loaded": name, "seconds": round(time.time() - started, 1)}), file=sys.stderr)
print(json.dumps({"device": args.device, "resident_models": len(kept)}))
