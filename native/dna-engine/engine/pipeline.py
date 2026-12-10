import json
import shutil
import time
from pathlib import Path

import numpy as np

import archaic
import clinical
import continents
import drugs
import genome as reader
import homozygosity
import impute
import lookup
import markers
import mtdna
import regions
import scores
import variants
import ychrom
from liftover import Chain

AUTOSOMES = [str(c) for c in range(1, 23)]
VERSION = 1


def pharmcat_keep(pack):
    keep = {}
    for s in drugs.positions(pack):
        keep.setdefault(s["chrom"], set()).add(s["pos"])
    return keep


def analyze(request, progress):
    started = time.time()
    pack = request["pack"]
    work = Path(request["work"]).resolve()
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    pack = dict(pack, work=str(work))
    threads = int(request.get("threads", 4))
    memory = int(request.get("memory_gb", 4))
    parallel = max(1, int(request.get("parallel", threads)))
    timing = {}

    def step(name, share, part=None, parts=None):
        progress(name, share, part, parts)

    step("read", 0.01)
    t = time.time()
    g = reader.read(request["file"], pack, keep=pharmcat_keep(pack))
    timing["read"] = round(time.time() - t, 1)
    result = {"version": VERSION, "source": {"kind": g.kind, "vendor": g.source, "build": g.build, "sex": g.sex or None, "genotypes": g.count, "notes": g.notes, "absent_sites_read_as_reference": g.absent_is_reference, "reference_blocks": g.reference_blocks}}

    lookup.write(request["genotypes"], g)
    step("markers", 0.04)
    result["markers"] = markers.evaluate(pack, g)
    step("clinvar", 0.06)
    t = time.time()
    result["clinvar"] = clinical.scan(pack, g)
    timing["clinvar"] = round(time.time() - t, 1)
    result["notable_variants"] = variants.notable(pack, g)
    step("lineages", 0.1)
    result["mtdna"] = mtdna.call(pack, g, work)
    result["y"] = ychrom.call(pack, g)
    common = continents.load(pack)
    result["homozygosity"] = homozygosity.runs(homozygosity.points(g, common))
    del common
    step("ancestry", 0.13)
    t = time.time()
    continental = continents.estimate(pack, g.dosage)
    result["continental_ancestry"] = continental
    timing["continental"] = round(time.time() - t, 1)
    population = continental["nearest"] if continental else "EUR"

    count = len(scores.reference(pack)) // len(scores.POPULATIONS)
    total = np.zeros(count)
    found = np.zeros(count, dtype=np.int64)
    flare_targets = []
    archaic_rows = archaic.table(pack)
    archaic_by_chrom = {}
    for row in archaic_rows:
        archaic_by_chrom.setdefault(row[0], []).append(row)
    frequencies = {}
    t = time.time()
    for i, chrom in enumerate(AUTOSOMES):
        step("impute" if g.kind == "chip" else "phase", 0.15 + 0.6 * i / len(AUTOSOMES), i + 1, len(AUTOSOMES))
        positions, alleles = impute.panel_sites(pack, chrom)
        flare_sites = regions.sites(pack, chrom)
        if g.kind == "chip":
            rows = impute.target_rows(g, chrom, positions, alleles)
        else:
            only = np.array(sorted(p for p, _, _ in flare_sites), dtype=np.int64)
            rows = impute.target_rows(g, chrom, positions, alleles, only=only)
        if not rows:
            continue
        target = work / f"target.chr{chrom}.vcf"
        impute.write_target(target, chrom, rows)
        out = impute.beagle(pack, chrom, target, work / f"phased.chr{chrom}", threads, memory, impute=g.kind == "chip")
        phased = impute.read_imputed(out)
        flare_target = work / f"flare-target.chr{chrom}.vcf.gz"
        if regions.write_target(flare_target, chrom, phased, flare_sites):
            flare_targets.append((chrom, flare_target))
        if g.kind == "chip":
            imputed = {(int(p), r, a): float(d) for p, r, a, d in zip(phased["pos"], phased["ref"], phased["alt"], phased["ds"])}
            dosage_at = lambda pos, ref, alt: imputed.get((pos, ref, alt))
            for c, p, a, b, *_ in archaic_by_chrom.get(chrom, []):
                d = imputed.get((p, a, b))
                if d is not None:
                    frequencies[(c, p)] = d / 2
                else:
                    d = imputed.get((p, b, a))
                    if d is not None:
                        frequencies[(c, p)] = 1 - d / 2
        else:
            dosage_at = lambda pos, ref, alt, chrom=chrom: g.dosage(chrom, pos, ref, alt)
        part, hits = scores.chromosome(pack, chrom, dosage_at, count)
        total += part
        found += hits
        target.unlink(missing_ok=True)
        out.unlink(missing_ok=True)
    timing["chromosomes"] = round(time.time() - t, 1)

    if g.kind == "chip":
        freq = lambda c, p, a, b: frequencies.get((c, p))
    else:
        def freq(c, p, a, b):
            d = g.dosage(c, p, a, b)
            return None if d is None else d / 2
    result["neanderthal"] = archaic.estimate(pack, freq)
    result["polygenic_scores"] = scores.results(pack, total, found, population)

    step("regions", 0.8)
    t = time.time()
    result["regional_ancestry"] = regions.estimate(pack, flare_targets, work, parallel) if flare_targets else None
    timing["regions"] = round(time.time() - t, 1)

    step("drugs", 0.92)
    t = time.time()
    chain = Chain(pack["chain_38_to_37"])
    pgx = drugs.pharmcat(pack, g, chain, work)
    diplotypes = {x["gene"]: x["diplotype"] for x in pgx["genes"]}
    pgx["annotations"] = drugs.annotations(pack, g, diplotypes)
    result["drug_response"] = pgx
    timing["drugs"] = round(time.time() - t, 1)

    timing["total"] = round(time.time() - started, 1)
    result["timing"] = timing
    output = Path(request["output"])
    output.parent.mkdir(parents=True, exist_ok=True)
    tmp = output.with_suffix(".tmp")
    tmp.write_text(json.dumps(result, ensure_ascii=False))
    tmp.replace(output)
    shutil.rmtree(work, ignore_errors=True)
    step("done", 1.0)
    return {"output": str(output), "seconds": timing["total"], "kind": g.kind, "sex": g.sex or None}
