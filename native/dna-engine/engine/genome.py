import bisect
import gzip
import io
import os
import zipfile
from dataclasses import dataclass, field
from pathlib import Path

from errors import DnaError
from liftover import Chain, flip

AUTOSOMES = [str(c) for c in range(1, 23)]
CHROMOSOMES = set(AUTOSOMES) | {"X", "Y", "MT"}
GRCH37_CHR1 = 249250621
GRCH38_CHR1 = 248956422
WHOLE_GENOME_VARIANTS = 1_000_000
BASES = set("ACGT")
PAR_X = ((60_001, 2_699_520), (154_931_044, 155_260_560))


@dataclass
class Genotypes:
    kind: str
    source: str
    build: int
    sex: str
    count: int
    calls: dict
    rsids: dict = field(default_factory=dict)
    nocalls: set = field(default_factory=set)
    absent_is_reference: bool = False
    reference_blocks: bool = False
    notes: list = field(default_factory=list)
    original_path: str = ""
    y_native: dict = field(default_factory=dict)
    native_small: dict = field(default_factory=dict)
    unknown: dict = field(default_factory=dict)

    def genotype(self, chrom, pos):
        return self.calls.get((chrom, pos))

    def dosage(self, chrom, pos, ref, alt):
        g = self.calls.get((chrom, pos))
        if g is None:
            if self.absent_is_reference and (chrom, pos) not in self.nocalls and self.covers(chrom) and not self.uncovered(chrom, pos):
                return 0
            return None
        if any(a not in (ref, alt) for a in g):
            return None
        return g.count(alt)

    def uncovered(self, chrom, pos):
        spans = self.unknown.get(chrom)
        if not spans:
            return False
        i = bisect.bisect_right(spans[0], pos) - 1
        return i >= 0 and spans[1][i] >= pos

    def covers(self, chrom):
        if chrom in AUTOSOMES:
            return True
        if chrom == "X":
            return True
        if chrom == "Y":
            return self.sex == "male"
        return chrom == "MT"

    def ploidy(self, chrom):
        if chrom == "Y" or chrom == "MT":
            return 1
        if chrom == "X" and self.sex == "male":
            return 1
        return 2


def _resources(pack):
    target = Path(pack["work"]) / "snps-resources"
    target.mkdir(parents=True, exist_ok=True)
    for name, source in (("chip_clusters.tsv.gz", pack["snps_chips"]), ("NCBI36_GRCh37.tar.gz", pack["snps_build36"])):
        link = target / name
        if not link.exists():
            try:
                os.link(source, link)
            except OSError:
                import shutil
                shutil.copyfile(source, link)
    return target


def _offline():
    import snps.resources as resources

    def refuse(self, url, filename, compress=False, timeout=30):
        destination = os.path.join(self._resources_dir, filename + (".gz" if compress and not filename.endswith(".gz") else ""))
        return destination if os.path.exists(destination) else ""

    resources.Resources._download_file = refuse


def open_text(path):
    path = str(path)
    with open(path, "rb") as f:
        head = f.read(4)
    if head[:2] == b"\x1f\x8b":
        return io.TextIOWrapper(gzip.open(path, "rb"), encoding="utf-8", errors="replace")
    if head == b"PK\x03\x04":
        archive = zipfile.ZipFile(path)
        names = [n for n in archive.namelist() if not n.endswith("/") and not n.split("/")[-1].startswith(".")]
        if not names:
            raise DnaError("unreadable", "the archive is empty")
        inner = max(names, key=lambda n: archive.getinfo(n).file_size)
        raw = archive.open(inner)
        if inner.lower().endswith(".gz"):
            raw = gzip.open(raw)
        return io.TextIOWrapper(raw, encoding="utf-8", errors="replace")
    return open(path, encoding="utf-8", errors="replace")


def is_vcf(path):
    with open_text(path) as f:
        for _ in range(200):
            line = f.readline()
            if not line:
                return False
            if line.startswith("##fileformat=VCF"):
                return True
            if line.startswith("#CHROM"):
                return True
            if not line.startswith("#"):
                return False
    return False


def norm_chrom(name):
    c = name[3:] if name.lower().startswith("chr") else name
    c = {"23": "X", "24": "Y", "25": "X", "26": "MT", "M": "MT", "x": "X", "y": "Y", "m": "MT", "MT": "MT"}.get(c, c)
    return c if c in CHROMOSOMES else None


def read_chip(path, pack):
    _offline()
    from snps import SNPs

    resources = _resources(pack)
    s = SNPs(str(path), resources_dir=str(resources), output_dir=str(Path(pack["work"]) / "snps-output"))
    if s.count == 0:
        raise DnaError("unreadable", "no genotypes could be read from the file")
    notes = []
    build = s.build
    if build not in (36, 37, 38):
        raise DnaError("unknown_build", f"genome build {build} cannot be used")
    if build != 37:
        remapped, missing = s.remap(37)
        if missing:
            notes.append(f"chromosomes left on build {build}: {', '.join(map(str, missing))}")
        notes.append(f"positions converted from build {build} to GRCh37")
    df = s.snps
    calls, rsids = {}, {}
    for rsid, chrom, pos, genotype in zip(df.index, df["chrom"].astype(str), df["pos"], df["genotype"]):
        c = norm_chrom(chrom)
        if c is None or not isinstance(genotype, str):
            continue
        g = genotype.upper()
        if not g or any(a not in BASES for a in g):
            continue
        key = (c, int(pos))
        calls[key] = g
        rsids[rsid] = key
    sex = {"Male": "male", "Female": "female"}.get(s.determine_sex() or "", "")
    source = s.source or "chip"
    return Genotypes(kind="chip", source=source, build=build, sex=sex, count=len(calls), calls=calls, rsids=rsids, notes=notes, original_path=str(path))


def vcf_build(header_lines):
    for line in header_lines:
        low = line.lower()
        if low.startswith("##contig=<id=chr1,") or low.startswith("##contig=<id=1,"):
            if f"length={GRCH37_CHR1}" in low:
                return 37
            if f"length={GRCH38_CHR1}" in low:
                return 38
        if low.startswith("##reference"):
            if "38" in low or "hg38" in low:
                return 38
            if "37" in low or "hg19" in low or "b37" in low:
                return 37
    return None


def read_vcf(path, pack, progress=None, keep=None):
    header = []
    calls, nocalls = {}, set()
    blocks = 0
    variants = 0
    sample_index = 9
    chain = None
    build = None
    het_x, called_x, haploid_x = 0, 0, 0
    y_calls = 0
    y_native = {}
    native_small = {}
    covered_until = {}
    gaps = []
    skipped = 0
    with open_text(path) as f:
        for line in f:
            if line.startswith("##"):
                header.append(line)
                continue
            if line.startswith("#CHROM"):
                build = vcf_build(header)
                if build is None:
                    raise DnaError("unknown_build", "the VCF header does not say which genome build it uses")
                if build == 38:
                    chain = Chain(pack["chain_38_to_37"])
                continue
            parts = line.rstrip("\n").split("\t", sample_index + 1)
            if len(parts) <= sample_index:
                continue
            chrom = norm_chrom(parts[0])
            if chrom is None:
                continue
            ref, alt = parts[3].upper(), parts[4].upper()
            fmt = parts[8].split(":")
            sample = parts[9].split("\t", 1)[0].split(":")
            gt = sample[fmt.index("GT")] if "GT" in fmt and fmt.index("GT") < len(sample) else "."
            alleles_ix = gt.replace("|", "/").split("/")
            start = int(parts[1])
            if alt in (".", "<NON_REF>", "<*>"):
                end = next((int(x[4:]) for x in parts[7].split(";") if x.startswith("END=")), start)
            else:
                end = start + len(ref) - 1
            passed = parts[6] in ("PASS", ".", "") or parts[6].startswith("PASS")
            last = covered_until.get(chrom, 0)
            if passed:
                if start > last + 1:
                    gaps.append((chrom, last + 1, start - 1))
                if end > last:
                    covered_until[chrom] = end
            if alt in (".", "<NON_REF>", "<*>"):
                blocks += 1
                continue
            if keep and chrom in keep and int(parts[1]) in keep[chrom] and "." not in alleles_ix:
                options = [ref] + alt.split(",")
                try:
                    native_small.setdefault(chrom, {})[int(parts[1])] = tuple(options[int(x)] for x in alleles_ix)
                except (ValueError, IndexError):
                    pass
            filt = parts[6]
            pos = int(parts[1])
            native = pos
            if build == 38:
                hit = chain.point(chrom, pos)
                if hit is None or norm_chrom(hit[0]) != chrom:
                    continue
                pos, strand = hit[1], hit[2]
            else:
                strand = "+"
            if filt not in ("PASS", ".", "") and not filt.startswith("PASS"):
                skipped += 1
                nocalls.add((chrom, pos))
                continue
            if any(x == "." for x in alleles_ix):
                nocalls.add((chrom, pos))
                continue
            options = [ref] + alt.split(",")
            try:
                letters = [options[int(x)] for x in alleles_ix]
            except (ValueError, IndexError):
                continue
            if any(len(a) != 1 or a not in BASES for a in letters):
                continue
            letters = [flip(a, strand) for a in letters]
            calls[(chrom, pos)] = "".join(letters)
            variants += 1
            if chrom == "X" and not any(a <= pos <= b for a, b in PAR_X):
                called_x += 1
                het_x += len(letters) == 2 and letters[0] != letters[1]
                haploid_x += len(letters) == 1
            if chrom == "Y" and len(letters) >= 1:
                y_calls += 1
                y_native[native] = flip(letters[0], strand)
            if progress and variants % 500_000 == 0:
                progress(variants)
    if build is None:
        raise DnaError("unreadable", "no VCF header was found")
    unknown = {}
    if blocks:
        spans = {}
        for chrom, a, b in gaps:
            if build == 38:
                x, y = chain.point(chrom, a), chain.point(chrom, b)
                if not x or not y or norm_chrom(x[0]) != chrom or norm_chrom(y[0]) != chrom:
                    continue
                a, b = min(x[1], y[1]), max(x[1], y[1])
            spans.setdefault(chrom, []).append((a, b))
        for chrom, items in spans.items():
            items.sort()
            unknown[chrom] = ([a for a, _ in items], [b for _, b in items])
    sex = ""
    if called_x >= 1000:
        sex = "male" if haploid_x / called_x > 0.5 or het_x / called_x < 0.2 else "female"
    whole = variants >= WHOLE_GENOME_VARIANTS
    notes = []
    if build == 38:
        notes.append("positions converted from GRCh38 to GRCh37")
    if skipped:
        notes.append(f"{skipped} calls that failed the file's own filters are treated as unknown")
    if whole and not blocks:
        notes.append("the file lists only differences from the reference; sites absent from it are read as matching the reference")
    return Genotypes(kind="wgs" if whole else "chip", source="sequencing", build=build, sex=sex, count=variants, calls=calls, nocalls=nocalls, absent_is_reference=whole, reference_blocks=bool(blocks), notes=notes, original_path=str(path), y_native=y_native, native_small=native_small, unknown=unknown)


def read(path, pack, progress=None, keep=None):
    if not Path(path).is_file():
        raise DnaError("missing", "the DNA file is missing")
    if is_vcf(path):
        try:
            genome = read_vcf(path, pack, progress, keep)
        except DnaError as e:
            if e.kind != "unknown_build":
                raise
            genome = None
        if genome is not None and genome.kind == "wgs":
            return genome
    return read_chip(path, pack)
