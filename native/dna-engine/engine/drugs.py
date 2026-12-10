import csv
import json
from pathlib import Path

import processes
from liftover import flip

LEVELS = ("1A", "1B", "2A", "2B", "3")


def positions(pack):
    out = []
    with open(pack["pharmcat_positions"]) as f:
        for line in f:
            if line[0] == "#":
                continue
            p = line.rstrip("\n").split("\t")
            gene = next((kv[3:] for kv in p[7].split(";") if kv.startswith("PX=")), "")
            out.append({"chrom": p[0][3:] if p[0].startswith("chr") else p[0], "raw": p[0], "pos": int(p[1]), "rsid": p[2], "ref": p[3], "alts": p[4].split(","), "gene": gene})
    return out


def genotype_at(genome, chain, site):
    alleles = [site["ref"]] + site["alts"]
    native = genome.native_small.get(site["chrom"], {}).get(site["pos"]) if genome.build == 38 else None
    if native is not None:
        if all(a in alleles for a in native):
            index = tuple(alleles.index(a) for a in native)
            return index if len(index) == 2 else (index[0], index[0])
        return None
    if any(len(a) != 1 for a in alleles):
        if genome.absent_is_reference and native is None and genome.build == 38:
            return (0, 0)
        return None
    key = genome.rsids.get(site["rsid"]) if site["rsid"] not in ("", ".") else None
    strand = "+"
    if key is None:
        hit = chain.point(site["chrom"], site["pos"])
        if hit is None:
            return None
        key, strand = (hit[0], hit[1]), hit[2]
    g = genome.genotype(*key)
    if g is None:
        if genome.absent_is_reference and key not in genome.nocalls:
            return (0, 0)
        return None
    letters = [flip(a, strand) for a in g]
    if not all(a in alleles for a in letters):
        letters = [flip(a, "-") for a in letters]
        if not all(a in alleles for a in letters):
            return None
    index = tuple(alleles.index(a) for a in letters)
    return index if len(index) == 2 else (index[0], index[0])


def write_vcf(path, genome, chain, pack):
    typed = 0
    sites = positions(pack)
    with open(path, "w", newline="\n") as out:
        out.write("##fileformat=VCFv4.2\n##FORMAT=<ID=GT,Number=1,Type=String,Description=\"Genotype\">\n")
        contigs = sorted({s["raw"] for s in sites}, key=lambda c: (len(c), c))
        for c in contigs:
            out.write(f"##contig=<ID={c},assembly=GRCh38>\n")
        out.write("#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tSAMPLE\n")
        for s in sites:
            gt = genotype_at(genome, chain, s)
            if gt is None:
                continue
            typed += 1
            out.write(f"{s['raw']}\t{s['pos']}\t{s['rsid']}\t{s['ref']}\t{','.join(s['alts'])}\t.\tPASS\tPX={s['gene']}\tGT\t{gt[0]}/{gt[1]}\n")
    return typed, len(sites)


def pharmcat(pack, genome, chain, work):
    folder = Path(work) / "pharmcat"
    folder.mkdir(parents=True, exist_ok=True)
    vcf = folder / "sample.vcf"
    typed, total = write_vcf(vcf, genome, chain, pack)
    processes.run([pack["java"], "-jar", pack["pharmcat_jar"], "-vcf", str(vcf), "-o", str(folder), "-reporterJson", "-reporterCallsOnlyTsv", "-del"], "pharmcat", cwd=str(folder))
    genes = []
    tsv = next(folder.glob("sample*.report.tsv"), None)
    if tsv:
        with open(tsv, newline="") as f:
            next(f)
            for r in csv.DictReader(f, delimiter="\t"):
                genes.append({"gene": r["Gene"], "diplotype": r["Source Diplotype"], "phenotype": r["Phenotype"].strip(), "activity_score": r["Activity Score"], "missing_positions": r["Missing positions"] == "yes"})
    guidance = []
    report = next(folder.glob("sample*.report.json"), None)
    if report:
        data = json.loads(report.read_text())
        for source, drugs in data.get("drugs", {}).items():
            for drug, entry in drugs.items():
                for guideline in entry.get("guidelines", []):
                    for a in guideline.get("annotations", []):
                        labels = [d.get("label") for g in a.get("genotypes", []) for d in g.get("diplotypes", []) if d.get("label")]
                        guidance.append({"drug": drug, "source": source, "recommendation": a.get("drugRecommendation") or "", "implications": a.get("implications") or [], "classification": a.get("classification") or "", "population": a.get("population") or "", "genotypes": labels, "url": guideline.get("url", "")})
    return {"genes": genes, "guidance": guidance, "positions_read": typed, "positions_total": total}


def annotations(pack, genome, diplotypes):
    out = []
    with open(Path(pack["tables"]) / "pharmgkb-annotations.tsv", newline="") as f:
        for r in csv.DictReader(f, delimiter="\t"):
            if r["level"] not in LEVELS:
                continue
            match = False
            variant = r["variant"]
            if variant.startswith("rs") and r.get("pos37"):
                g = genome.genotype(r["chrom37"], int(r["pos37"]))
                if g is None and genome.absent_is_reference and r.get("ref37"):
                    g = r["ref37"] * 2
                if g:
                    match = sorted(g) == sorted(r["genotype"]) if len(r["genotype"]) == 2 and r["genotype"].isalpha() else False
            elif "*" in variant:
                gene = r["gene"].split(";")[0]
                person = diplotypes.get(gene)
                if person:
                    mine = sorted(person.split("/"))
                    theirs = r["genotype"].strip()
                    match = sorted(theirs.split("/")) == mine if "/" in theirs else theirs in mine
            if match:
                out.append({"annotation": r["annotation_id"], "variant": variant, "gene": r["gene"], "level": r["level"], "category": r["category"], "drugs": r["drugs"], "phenotypes": r["phenotypes"], "genotype": r["genotype"], "text": r["text"]})
    return out
