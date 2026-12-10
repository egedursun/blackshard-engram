import csv
from pathlib import Path

import processes
from errors import DnaError

TREE = "phylotree-rcrs@17.3"
LENGTH = 16569


def call(pack, genome, work):
    reference = Path(pack["rcrs"]).read_text().split("\n", 1)[1].replace("\n", "").strip()
    mt = {p: g for (c, p), g in genome.calls.items() if c == "MT" and g and len(set(g)) == 1 and g[0] in "ACGT"}
    if not mt and not genome.absent_is_reference:
        return None
    if genome.kind == "wgs" and genome.absent_is_reference:
        positions = None
        diffs = [f"{p}{g[0]}" for p, g in sorted(mt.items()) if p <= LENGTH and reference[p - 1] != g[0]]
    else:
        positions = sorted(p for p in mt if p <= LENGTH)
        diffs = [f"{p}{mt[p][0]}" for p in positions if reference[p - 1] != mt[p][0]]
    hsd = Path(work) / "mt.hsd"
    out = Path(work) / "mt.tsv"
    span = f"1-{LENGTH}" if positions is None else ";".join(map(str, positions))
    hsd.write_text("SampleID\tRange\tHaplogroup\tPolymorphisms\n" + f"sample\t{span}\t?\t" + "\t".join(diffs) + "\n")
    processes.run([pack["java"], "-jar", str(Path(pack["haplogrep"]) / "haplogrep3.jar"), "classify", "--tree", TREE, "--in", str(hsd), "--out", str(out), "--extend-report"], "haplogrep", cwd=pack["haplogrep"])
    if not out.exists():
        raise DnaError("haplogrep", "Haplogrep wrote no output")
    with open(out, newline="") as f:
        row = next(csv.DictReader(f, delimiter="\t"))
    return {"haplogroup": row.get("Haplogroup", "").strip('"'), "quality": round(float(row.get("Quality", 0) or 0), 3), "sites_read": LENGTH if positions is None else len(positions), "differences_from_reference": len(diffs)}
