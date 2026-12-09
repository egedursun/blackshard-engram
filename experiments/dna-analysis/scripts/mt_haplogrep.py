import csv
import gzip
import json
import os
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
WORK = DATA / "mt"
OUT = ROOT / "results" / "stage4-mt.json"
TREE = "phylotree-rcrs@17.3"
EXE = DATA / "gnomancer" / "tools" / "haplogrep3" / "haplogrep3"
CHIPS = {
    "23andMe v5": "openhumans/person-a/chip-23andme-v5.txt",
    "AncestryDNA": "openhumans/person-a/chip-ancestrydna.txt",
}


def chip_positions(path):
    out = set()
    for line in open(DATA / path, errors="replace"):
        parts = line.replace(",", "\t").split()
        if len(parts) >= 3 and parts[1] in ("MT", "M", "26") and parts[2].isdigit():
            out.add(int(parts[2]))
    return out


def load_panel():
    samples, variants = None, []
    with gzip.open(DATA / "1000g" / "chrMT.vcf.gz", "rt") as f:
        for line in f:
            if line.startswith("##"):
                continue
            if line.startswith("#CHROM"):
                samples = line.rstrip("\n").split("\t")[9:]
                continue
            parts = line.rstrip("\n").split("\t")
            pos, ref, alts = int(parts[1]), parts[3], parts[4].split(",")
            if len(ref) != 1 or any(len(a) != 1 for a in alts):
                continue
            variants.append((pos, alts, [g.split(":")[0] for g in parts[9:]]))
    return samples, variants


def write_hsd(path, samples, variants, keep):
    with open(path, "w") as f:
        f.write("SampleID\tRange\tHaplogroup\tPolymorphisms\n")
        rng = "1-16569" if keep is None else ";".join(map(str, sorted(keep)))
        for i, s in enumerate(samples):
            diffs = []
            for pos, alts, gts in variants:
                if keep is not None and pos not in keep:
                    continue
                g = gts[i]
                if g in (".", "0") or not g.isdigit():
                    continue
                diffs.append(f"{pos}{alts[int(g) - 1]}")
            f.write(f"{s}\t{rng}\t?\t" + "\t".join(diffs) + "\n")


def classify(hsd, out):
    env = dict(os.environ)
    env["JAVA_HOME"] = str(next((DATA / "tools").glob("jdk-*-jre")) / "Contents" / "Home")
    env["PATH"] = env["JAVA_HOME"] + "/bin:" + env["PATH"]
    started = time.time()
    subprocess.run([str(EXE), "classify", "--tree", TREE, "--in", str(hsd), "--out", str(out)], check=True, capture_output=True, text=True, env=env, cwd=str(EXE.parent))
    with open(out, newline="") as f:
        calls = {r["SampleID"].strip('"'): r["Haplogroup"].strip('"') for r in csv.DictReader(f, delimiter="\t")}
    return calls, time.time() - started


def compare(truth, test):
    same = prefix = letter = 0
    for s, t in truth.items():
        c = test.get(s, "")
        same += c == t
        prefix += bool(c) and (t.startswith(c.rstrip("'")) or c.startswith(t))
        letter += c[:1] == t[:1]
    n = len(truth)
    return {"identical": same, "consistent": prefix, "same_letter": letter, "samples": n}


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    samples, variants = load_panel()
    write_hsd(WORK / "full.hsd", samples, variants, None)
    truth, seconds = classify(WORK / "full.hsd", WORK / "full.tsv")
    result = {"tree": TREE, "samples": len(samples), "full_seconds": round(seconds, 1), "chips": {}}
    for name, path in CHIPS.items():
        keep = chip_positions(path)
        slug = name.lower().replace(" ", "-")
        write_hsd(WORK / f"{slug}.hsd", samples, variants, keep)
        calls, secs = classify(WORK / f"{slug}.hsd", WORK / f"{slug}.tsv")
        result["chips"][name] = {"positions": len(keep), "seconds": round(secs, 1), **compare(truth, calls)}
    OUT.write_text(json.dumps(result, indent=1))
    print(json.dumps(result, indent=1))


if __name__ == "__main__":
    main()
