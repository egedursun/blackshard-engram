import bisect
import concurrent.futures
import csv
import os
import gzip
import json
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
IMP = DATA / "imputation"
PKG = DATA / "venv" / "lib" / "python3.12" / "site-packages" / "gnomancer" / "data" / "pgs"
OUT = ROOT / "results" / "stage5-imputation.json"
POP = "EUR"
CHROMS = [str(c) for c in range(1, 23)]
PEOPLE = [
    ("A 23andMe v5", "a-v5", "openhumans/person-a/chip-23andme-v5.txt", "a-wgs"),
    ("A AncestryDNA", "a-anc", "openhumans/person-a/chip-ancestrydna.txt", "a-wgs"),
    ("B 23andMe v5", "b-v5", "openhumans/person-b/chip-23andme-2018.txt", "b-wgs"),
    ("C 23andMe v3", "c-v3", "openhumans/person-c/chip-23andme-2016.header-restored.txt", "c-wgs"),
]


def java():
    return str(next((DATA / "tools").glob("jdk-*-jre")) / "Contents" / "Home" / "bin" / "java")


def sites(chrom):
    path = IMP / f"chr{chrom}.sites.tsv.gz"
    if not path.exists():
        partial = path.with_name(path.name + ".partial")
        with gzip.open(partial, "wt") as out:
            proc = subprocess.Popen([java(), "-jar", str(IMP / "unbref3.jar"), str(IMP / f"chr{chrom}.bref3")], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
            for line in proc.stdout:
                if not line.startswith("##"):
                    out.write("\t".join(line.split("\t", 5)[:5]) + "\n")
            proc.wait()
        os.replace(partial, path)
    table = {}
    with gzip.open(path, "rt") as f:
        for line in f:
            if line.startswith("#"):
                continue
            _, pos, rsid, ref, alt = line.rstrip("\n").split("\t")
            if len(ref) == 1 and len(alt) == 1:
                table[int(pos)] = (rsid, ref, alt)
    return table


def read_chip(path):
    by_chrom = {c: [] for c in CHROMS}
    for line in open(DATA / path, errors="replace"):
        if line.startswith("#"):
            continue
        parts = line.replace(",", "\t").replace('"', "").split()
        if len(parts) == 5:
            chrom, pos, g = parts[1], parts[2], (parts[3] + parts[4]).upper()
        elif len(parts) == 4:
            chrom, pos, g = parts[1], parts[2], parts[3].upper()
        else:
            continue
        if chrom in by_chrom and pos.isdigit() and len(g) == 2:
            by_chrom[chrom].append((int(pos), g))
    return by_chrom


def target(chrom, calls, table, path):
    rows = []
    for pos, g in calls:
        s = table.get(pos)
        if s and all(x in (s[1], s[2]) for x in g):
            rows.append((pos, f"{chrom}\t{pos}\t{s[0]}\t{s[1]}\t{s[2]}\t.\tPASS\t.\tGT\t" + "/".join("0" if x == s[1] else "1" for x in g)))
    with open(path, "w") as out:
        out.write(f"##fileformat=VCFv4.2\n##contig=<ID={chrom}>\n##FORMAT=<ID=GT,Number=1,Type=String,Description=\"Genotype\">\n#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tS\n")
        for _, r in sorted(rows):
            out.write(r + "\n")
    return len(rows)


def score_keys():
    index = json.loads((PKG / "index.json").read_text())
    scores = {}
    for pid in index:
        harmonized = {}
        build = None
        with gzip.open(DATA / "pgs" / f"{pid}_hmPOS_GRCh38.txt.gz", "rt") as f:
            lines = []
            for line in f:
                if line.startswith("#genome_build="):
                    build = line.strip().split("=", 1)[1]
                if not line.startswith("#"):
                    lines.append(line)
        for r in csv.DictReader(lines, delimiter="\t"):
            if r.get("hm_pos"):
                pos37 = (r["chr_name"], int(r["chr_position"])) if build == "GRCh37" and r.get("chr_position", "").isdigit() else None
                harmonized[(r["hm_chr"], int(r["hm_pos"]))] = (r.get("hm_rsID") or r.get("rsID") or None, pos37)
        with open(PKG / f"{pid}.tsv", newline="") as f:
            variants = list(csv.DictReader((l for l in f if not l.startswith("#")), delimiter="\t"))
        for v in variants:
            v["keys"] = harmonized.get((v["chrom"], int(v["pos"])), (None, None))
        scores[pid] = {"meta": index[pid], "variants": variants}
    return scores


def dosages(prefix, wanted_ids, wanted_pos):
    found = {}
    for chrom in CHROMS:
        path = IMP / "work" / f"{prefix}.chr{chrom}.vcf.gz"
        if not path.exists():
            continue
        with gzip.open(path, "rt") as f:
            for line in f:
                if line.startswith("#"):
                    continue
                c, pos, rsid, ref, alt, _, _, _, fmt, sample = line.rstrip("\n").split("\t")[:10]
                key_pos = (c, int(pos))
                if "," in alt or (rsid not in wanted_ids and key_pos not in wanted_pos):
                    continue
                fields = dict(zip(fmt.split(":"), sample.split(":")))
                ds = float(fields["DS"]) if "DS" in fields else sum(int(x) for x in fields["GT"].replace("|", "/").split("/"))
                entry = (ref, alt, ds)
                if rsid in wanted_ids:
                    found[rsid] = entry
                found[key_pos] = entry
    return found


def flip(a):
    return {"A": "T", "T": "A", "C": "G", "G": "C"}.get(a, a)


def compute(scores, found):
    out = {}
    for pid, s in scores.items():
        total, used = 0.0, 0
        for v in s["variants"]:
            w, p = float(v["weight"]), float(v[f"af_{POP}"])
            rsid, pos37 = v["keys"]
            hit = found.get(rsid) if rsid else None
            hit = hit or (found.get(pos37) if pos37 else None)
            other = v["alt"] if v["effect"] == v["ref"] else v["ref"]
            dose = None
            if hit:
                ref, alt, ds = hit
                if {ref, alt} == {v["effect"], other}:
                    dose = ds if alt == v["effect"] else 2 - ds
                elif {flip(ref), flip(alt)} == {v["effect"], other} and {ref, alt} not in ({"A", "T"}, {"C", "G"}):
                    dose = ds if flip(alt) == v["effect"] else 2 - ds
            if dose is None:
                total += 2 * p * w
            else:
                total += dose * w
                used += 1
        ref = s["meta"]["reference"][POP]["scores"]
        pct = 100 * (bisect.bisect_left(ref, total) + bisect.bisect_right(ref, total)) / (2 * len(ref))
        out[pid] = {"label": s["meta"]["label"], "found": used, "variants": len(s["variants"]), "percentile": round(pct, 1)}
    return out


def main():
    (IMP / "work").mkdir(exist_ok=True)
    tables = {}
    started = time.time()
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        for c, table in zip(CHROMS, pool.map(sites, CHROMS)):
            tables[c] = table
    print(f"panel sites ready in {time.time() - started:.0f}s", flush=True)
    scores = score_keys()
    wanted_ids = {v["keys"][0] for s in scores.values() for v in s["variants"] if v["keys"][0]}
    wanted_pos = {v["keys"][1] for s in scores.values() for v in s["variants"] if v["keys"][1]}
    report = []
    for name, prefix, chip, wgs in PEOPLE:
        calls = read_chip(chip)
        t0 = time.time()
        peak = 0
        for c in CHROMS:
            vcf = IMP / "work" / f"{prefix}.chr{c}.target.vcf"
            out = IMP / "work" / f"{prefix}.chr{c}"
            if (out.parent / f"{out.name}.vcf.gz").exists():
                continue
            target(c, calls[c], tables[c], vcf)
            proc = subprocess.run(["/usr/bin/time", "-l", java(), "-Xmx8g", "-jar", str(IMP / "beagle.jar"), f"gt={vcf}", f"ref={IMP / f'chr{c}.bref3'}", f"map={IMP / f'plink.chr{c}.GRCh37.map'}", f"out={out}"], capture_output=True, text=True)
            for line in proc.stderr.splitlines():
                if "maximum resident set size" in line:
                    peak = max(peak, int(line.split()[0]))
        seconds = time.time() - t0
        timing = IMP / "work" / f"{prefix}.timing.json"
        if seconds > 5 or not timing.exists():
            timing.write_text(json.dumps({"seconds": seconds, "peak": peak}))
        saved = json.loads(timing.read_text())
        seconds, peak = saved["seconds"], saved["peak"]
        result = compute(scores, dosages(prefix, wanted_ids, wanted_pos))
        truth = {r["id"]: r.get("percentile") for r in json.loads((DATA / "runs" / wgs / "summary.json").read_text())["polygenic"]["results"]}
        for pid, r in result.items():
            r["wgs_percentile"] = truth.get(pid)
        report.append({"chip": name, "impute_seconds": round(seconds, 1), "peak_memory_mb": round(peak / 1048576), "scores": result})
        print(f"== {name}: imputed in {seconds:.0f}s, peak {peak / 1048576:.0f} MB", flush=True)
        for pid, r in result.items():
            print(f"   {r['label'][:24]:24} found {r['found']:3}/{r['variants']:3}  imputed {r['percentile']:5}  | wgs {r['wgs_percentile']}", flush=True)
    OUT.write_text(json.dumps(report, indent=1))
    diffs = [abs(r["percentile"] - r["wgs_percentile"]) for p in report for r in p["scores"].values() if r["wgs_percentile"] is not None]
    print(f"mean |diff| {sum(diffs) / len(diffs):.1f} over {len(diffs)}, within 10: {sum(d <= 10 for d in diffs)}", flush=True)


if __name__ == "__main__":
    main()
