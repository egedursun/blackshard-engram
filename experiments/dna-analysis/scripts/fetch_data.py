import hashlib
import json
import os
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
MANIFEST = ROOT / "results" / "sources.tsv"

OPEN_HUMANS = "https://www.openhumans.org/api/public-data/?limit=1000"
ZENODO = "https://zenodo.org/api/records/{record}"
FIGSHARE = "https://api.figshare.com/v2/articles/{article}"
KG = "https://ftp.1000genomes.ebi.ac.uk/vol1/ftp/release/20130502"
KG_AWS = "https://1000genomes.s3.amazonaws.com/release/20130502"
GIAB = "https://ftp-trace.ncbi.nlm.nih.gov/ReferenceSamples/giab/release/AshkenazimTrio/HG002_NA24385_son/NISTv4.2.1/GRCh38"

OPEN_HUMANS_FILES = [
    ("person-a", "chip-23andme-v5", 83133526),
    ("person-a", "chip-ancestrydna", 83133528),
    ("person-a", "wgs-30x-1", 83136874),
    ("person-a", "wgs-30x-2", 83136877),
    ("person-b", "chip-23andme-2018", 29316),
    ("person-b", "wgs-nebula", 20063874),
    ("person-c", "chip-23andme-2016", 8555),
    ("formats", "ftdna-2022", 45054385),
    ("formats", "myheritage-2026", 83464335),
    ("formats", "myheritage-2018-csv", 31707),
    ("formats", "myheritage-2018-txt", 88363),
    ("formats", "myheritage-2026-vcf", 83431971),
]

ZENODO_FILES = [
    ("corpas", "wgs-grch38-snp", 19326548, "15001711233855A.grch38.snp.vcf.gz", "CC0-1.0"),
    ("corpas", "wgs-grch38-indel", 19326548, "15001711233855A.grch38.indel.vcf.gz", "CC0-1.0"),
    ("corpas", "wgs-grch37-snp", 19285821, "15001711233855A.all_chroms.snp.vcf.gz", "CC0-1.0"),
]

FIGSHARE_FILES = [
    ("corpas", "chip-23andme-v2", 92682, "Son's 23andMe genotype chip array version 2.txt", "CC-BY-4.0"),
]

KG_FILES = [
    ("1000g", "chip-omni25.vcf.gz", f"{KG_AWS}/supporting/hd_genotype_chip/ALL.chip.omni_broad_sanger_combined.20140818.snps.genotypes.vcf.gz"),
    ("1000g", "chip-omni25.vcf.gz.tbi", f"{KG_AWS}/supporting/hd_genotype_chip/ALL.chip.omni_broad_sanger_combined.20140818.snps.genotypes.vcf.gz.tbi"),
    ("1000g", "omni-samples.panel", f"{KG}/supporting/hd_genotype_chip/omni_samples.20141118.panel"),
    ("1000g", "chrY-60555-snps.vcf.gz", f"{KG}/supporting/chrY/ALL.chrY_10Mbp_mask.glia_freebayes_maxLikGT_siteQC.20130502.60555_biallelic_snps.vcf.gz"),
    ("1000g", "chrY-haplogroup-calls.txt", f"{KG}/supporting/chrY/1000Y.sample_level_haplogroup_calls.ver5.txt"),
    ("1000g", "chrY-supplementary.tar.gz", f"{KG}/supporting/chrY/1000Y.Supplementary.Data.File.20160224.tar.gz"),
    ("1000g", "chrMT.vcf.gz", f"{KG}/ALL.chrMT.phase3_callmom-v0_4.20130502.genotypes.vcf.gz"),
    ("1000g", "samples.panel", f"{KG}/integrated_call_samples_v3.20130502.ALL.panel"),
]

PUBLIC_FILES = [
    ("formats", "livingdna-snps-fixture.csv", "https://raw.githubusercontent.com/apriha/snps/5bc14cb55e969b085fb634af358ba5ff6d92b056/tests/input/livingdna.csv", "BSD-3-Clause (snps test fixture, synthetic)"),
    ("person-c", "wgs-giab-benchmark-grch38.vcf.gz", f"{GIAB}/HG002_GRCh38_1_22_v4.2.1_benchmark.vcf.gz", "NIST public data"),
    ("person-c", "wgs-giab-benchmark-grch38.bed", f"{GIAB}/HG002_GRCh38_1_22_v4.2.1_benchmark_noinconsistent.bed", "NIST public data"),
]


def get_json(url):
    with urllib.request.urlopen(url, timeout=120) as r:
        return json.load(r)


def open_humans_page(offset):
    page = get_json(f"{OPEN_HUMANS}&offset={offset}")
    return {item["id"]: (item["download_url"], item["basename"]) for item in page["results"]}, page.get("next")


def open_humans_urls(wanted):
    cache = DATA / "openhumans" / "pages.json"
    pages = {int(k): v for k, v in json.loads(cache.read_text()).items()} if cache.exists() else {}
    found = {}
    for offset in sorted({pages[f] for f in wanted if f in pages}):
        print(f"  listing page at offset {offset}", flush=True)
        page, _ = open_humans_page(offset)
        found.update({f: page[f] for f in wanted if f in page})
    if len(found) < len(wanted):
        offset, url = 0, True
        while url and len(found) < len(wanted):
            print(f"  listing offset {offset}", flush=True)
            page, url = open_humans_page(offset)
            for f in page:
                pages[f] = offset
            found.update({f: page[f] for f in wanted if f in page})
            offset += 1000
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps(pages))
    missing = set(wanted) - set(found)
    if missing:
        sys.exit(f"Open Humans files not found: {sorted(missing)}")
    return found


def suffix(name):
    lower = name.lower()
    for ext in (".vcf.gz", ".vcf.bz2", ".txt.gz", ".zip", ".vcf", ".txt", ".csv", ".gz", ".bz2"):
        if lower.endswith(ext):
            return ext
    return ""


def download(url, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.name + ".partial")
    if target.exists():
        return
    have = partial.stat().st_size if partial.exists() else 0
    request = urllib.request.Request(url, headers={"Range": f"bytes={have}-"} if have else {})
    with urllib.request.urlopen(request, timeout=300) as r, open(partial, "ab" if have and r.status == 206 else "wb") as out:
        while chunk := r.read(1 << 20):
            out.write(chunk)
    os.replace(partial, target)
    print(f"  {target.relative_to(ROOT)}  {target.stat().st_size:,} bytes", flush=True)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(1 << 20):
            h.update(chunk)
    return h.hexdigest()


def main():
    rows = []
    print("Open Humans")
    have = {fid: next((DATA / "openhumans" / person).glob(f"{role}.*"), None) for person, role, fid in OPEN_HUMANS_FILES}
    urls = open_humans_urls({fid for fid, path in have.items() if path is None}) if None in have.values() else {}
    for person, role, fid in OPEN_HUMANS_FILES:
        target = have[fid]
        if target is None:
            link, base = urls[fid]
            target = DATA / "openhumans" / person / f"{role}{suffix(base)}"
            download(link, target)
        rows.append((target, f"openhumans:{fid}", "CC0-1.0"))
    print("Zenodo")
    for person, role, record, key, license in ZENODO_FILES:
        files = {f["key"]: f for f in get_json(ZENODO.format(record=record))["files"]}
        target = DATA / person / f"{role}{suffix(key)}"
        download(files[key]["links"]["self"], target)
        rows.append((target, f"zenodo:{record}/{key}", license))
    print("figshare")
    for person, role, article, name, license in FIGSHARE_FILES:
        files = {f["name"]: f for f in get_json(FIGSHARE.format(article=article))["files"]}
        target = DATA / person / f"{role}{suffix(name)}"
        download(files[name]["download_url"], target)
        rows.append((target, f"figshare:{article}/{name}", license))
    print("GIAB")
    for person, name, url, license in PUBLIC_FILES:
        target = DATA / ("formats" if person == "formats" else f"openhumans/{person}") / name
        download(url, target)
        rows.append((target, url, license))
    print("1000 Genomes")
    for group, name, url in KG_FILES:
        target = DATA / group / name
        download(url, target)
        rows.append((target, url, "1000 Genomes open data"))
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    with open(MANIFEST, "w") as out:
        out.write("file\tbytes\tsha256\tsource\tlicense\n")
        for target, source, license in rows:
            out.write(f"{target.relative_to(ROOT)}\t{target.stat().st_size}\t{sha256(target)}\t{source}\t{license}\n")
    print(f"manifest: {MANIFEST.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
