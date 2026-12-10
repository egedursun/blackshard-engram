import gzip
import json
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
PACK = DATA / "pack" / "flare"
TOOLS = DATA / "tools"
IMP = DATA / "imputation"
WORK = DATA / "flare-single"
OUT = ROOT / "results" / "stage18-flare-single.json"
CHROMS = [str(c) for c in range(1, 23)]
FLARE = TOOLS / "flare" / "flare.jar"
BREF3 = TOOLS / "bref3.27Feb25.75f.jar"


def java():
    return str(next(TOOLS.glob("jdk-*-jre")) / "Contents" / "Home" / "bin" / "java")


def sites_and_bref3(c):
    vcf = PACK / f"chr{c}.ref.vcf.gz"
    with gzip.open(vcf, "rt") as f, gzip.open(PACK / f"chr{c}.sites.tsv.gz", "wt") as out:
        for line in f:
            if line[0] != "#":
                q = line.split("\t", 5)
                out.write(f"{q[1]}\t{q[3]}\t{q[4]}\n")
    with open(PACK / f"chr{c}.ref.bref3", "wb") as out:
        subprocess.run(f"gzip -dc '{vcf}' | '{java()}' -jar '{BREF3}'", shell=True, stdout=out, check=True, stderr=subprocess.DEVNULL)
    return c


def model():
    subprocess.run([java(), "-Xmx4g", "-jar", str(FLARE), f"ref={PACK / 'chr1.ref.vcf.gz'}", f"ref-panel={PACK / 'panel.txt'}", f"gt={WORK / 'chr1.study.vcf.gz'}", f"map={IMP / 'plink.chr1.GRCh37.map'}", f"out={WORK / 'model-build'}", "array=true", "em=false", "nthreads=7"], check=True, capture_output=True)
    (PACK / "flare.model").write_text((WORK / "model-build.model").read_text())


def prepare(prefix):
    for c in CHROMS:
        wanted = set()
        with gzip.open(PACK / f"chr{c}.sites.tsv.gz", "rt") as f:
            for line in f:
                p, ref, alt = line.rstrip("\n").split("\t")
                wanted.add((p, ref, alt))
        with gzip.open(IMP / "work" / f"{prefix}.chr{c}.vcf.gz", "rt") as src, gzip.open(WORK / f"p.chr{c}.vcf.gz", "wt", compresslevel=1) as dst:
            for line in src:
                if line[0] == "#":
                    dst.write(line)
                    continue
                q = line.split("\t", 10)
                if (q[1], q[3], q[4]) in wanted:
                    dst.write("\t".join(q[:8] + ["GT", q[9].split(":", 1)[0].rstrip("\n")]) + "\n")


def run(reference_suffix):
    for c in CHROMS:
        subprocess.run([java(), "-Xmx4g", "-jar", str(FLARE), f"ref={PACK / f'chr{c}.ref{reference_suffix}'}", f"ref-panel={PACK / 'panel.txt'}", f"gt={WORK / f'p.chr{c}.vcf.gz'}", f"map={IMP / f'plink.chr{c}.GRCh37.map'}", f"out={WORK / f'r.chr{c}'}", "array=true", "em=false", f"model={PACK / 'flare.model'}", "nthreads=7"], check=True, capture_output=True)


def shares():
    total, names = None, None
    for c in CHROMS:
        with gzip.open(WORK / f"r.chr{c}.anc.vcf.gz", "rt") as f:
            for line in f:
                if line.startswith("##ANCESTRY"):
                    names = {int(v): k for k, v in (x.split("=") for x in line.strip()[len("##ANCESTRY=<"):-1].split(","))}
                    total = np.zeros(len(names)) if total is None else total
                elif line[0] != "#":
                    q = line.rstrip("\n").split("\t")
                    fmt, v = q[8].split(":"), q[9].split(":")
                    total[int(v[fmt.index("AN1")])] += 1
                    total[int(v[fmt.index("AN2")])] += 1
    total /= total.sum()
    return {names[i]: round(float(x), 3) for i, x in sorted(enumerate(total), key=lambda x: -x[1]) if x >= 0.01}


def main():
    step = sys.argv[1]
    if step == "build":
        t = time.time()
        with ThreadPoolExecutor(7) as pool:
            list(pool.map(sites_and_bref3, CHROMS))
        built = time.time() - t
        t = time.time()
        model()
        print(json.dumps({"sites_and_bref3_seconds": round(built, 1), "model_seconds": round(time.time() - t, 1)}))
        return
    report = {}
    t = time.time()
    prepare("a-v5")
    report["prepare_seconds"] = round(time.time() - t, 1)
    for label, suffix in (("vcf", ".vcf.gz"), ("bref3", ".bref3")):
        t = time.time()
        run(suffix)
        report[f"flare_{label}_seconds"] = round(time.time() - t, 1)
        report[f"shares_{label}"] = shares()
    OUT.write_text(json.dumps(report, indent=1))
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
