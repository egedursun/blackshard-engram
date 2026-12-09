# DNA analysis experiment

Can a raw DNA file be turned into reliable, agent-readable results on macOS, Windows and Linux with ready-made open-source tools and open data? The pipeline under test:

```
DNA file  ->  analysis  ->  structured results  ->  tools  ->  agent
```

Scope: health markers, carrier status, traits, ancestry proportions, maternal (mtDNA) and paternal (Y) haplogroups, drug response, ClinVar findings and small polygenic scores, from consumer chips (23andMe, AncestryDNA, MyHeritage, FamilyTreeDNA, LivingDNA) and whole-genome VCF files. Ready tools were run first; a part was written here only where no usable tool exists.

Every number in this folder is labeled **measured** (run here), **documented** (from a paper, model card or source code) or **estimate**.

Date: 2026-12-10. Machine: Apple M5 Pro (5 + 10 cores), 48 GB unified memory, macOS 27.2.1. Windows and Linux were not run.

---

## 1. Test data

The files are downloaded by `scripts/fetch_data.py` into `data/`, which git ignores; no downloaded file is committed. The results in `results/` and below contain individual findings about the donors (genotypes at a few sites, haplogroups, score bands), always under their public record number and derived only from data they released as CC0. `results/sources.tsv` lists every file with its size, SHA-256, source and license.

| Set | What | Why | License |
|---|---|---|---|
| Person A | Open Humans files 83133526 (23andMe v5, 638,463 rows), 83133528 (AncestryDNA, 650,411 rows), 83136874 and 83136877 (Sequencing.com 30x whole genome, GRCh38, 4.9 M variants plus 14.2 M reference blocks); all uploaded by the same member in September 2025 | Two current chips and a whole genome of one person | CC0, chosen by the member when making the data public |
| Person B | Open Humans files 29316 (23andMe v5, generated January 2018) and 20063874 (Nebula whole genome, GRCh38, 5.0 M variants) | A current chip against a consumer whole genome | CC0 |
| Person C | Open Humans file 8555 (23andMe v3, generated 2013, 960,613 rows) and the NIST GIAB HG002 v4.2.1 GRCh38 benchmark (4.0 M variants) | An older chip against the best-validated whole genome there is | CC0; NIST data is public |
| Manuel Corpas | Whole-genome SNPs on GRCh38 (3.4 M) and GRCh37 (3.7 M) (Zenodo 19326548, 19285821) and his 23andMe v2 chip (figshare 92682, "Son", 576,517 rows) | A person who donated his genome for research, with both kinds of data | Genome CC0; chip CC BY 4.0, attribution: Corpas M. et al., figshare 2012 |
| 1000 Genomes | Illumina Omni 2.5 chip genotypes of 2,318 people, chrMT calls of 2,534, the Y-chromosome study of 1,244 men (Poznik et al. 2016: 60,555 SNPs and haplogroup calls) | Population-scale ground truth for ancestry and haplogroups | Open data; cite the 1000 Genomes Project and Poznik et al., Nat Genet 2016 |

Privacy rules for this experiment: files are referred to by their record number only, never by a name that appears in a file name; nobody is identified or linked to other sources; downloaded files never leave `data/`.

Rejected: a first Person B whose Dante Labs file held only 190 variants (measured), and PGP Harvard, whose site serves a certificate for another host name.

## 2. Tools

| Tool | Version | Role | License | Size |
|---|---|---|---|---|
| gnomancer | 0.7.0 @ `a13e79aa4587f16b424e617cc602188f0ac685e3` | Parsing, marker panel, ClinVar scan, runs PharmCAT and Haplogrep 3, polygenic scores on whole genomes | MIT | 172 MB environment with `snps` 2.12.1 (measured) |
| PharmCAT | 3.4.0 | Drug response | MPL-2.0 | 32 MB (measured) |
| Haplogrep 3 | 3.3.2, tree `phylotree-rcrs@17.3` | mtDNA haplogroup | MIT; trees MIT | 54 MB (measured) |
| Java | Temurin 21 JRE | Runs PharmCAT and Haplogrep 3 | GPLv2 with Classpath Exception | 151 MB on macOS arm64 (measured) |
| ClinVar | 2026-12-08 (GRCh37 and GRCh38) | Variant classifications | NCBI public data | 193 + 193 MB (measured) |
| ezancestry + Yleaf | via gnomancer, Python 3.11 side environment | Ancestry, Y on whole genomes | MIT; GPL-3.0 | about 0.9 GB (measured) |
| Beagle | 5.5, `beagle.27Feb25.75f.jar` | Imputation of chips for polygenic scores | GPL-3.0 | 0.3 MB (measured) |
| 1000 Genomes phase 3 v5a reference | b37 bref3, 22 files | Imputation reference | 1000 Genomes open data | 6.6 GB (measured) |

yhaplo (23andMe, non-commercial research licence) was deliberately not installed.

## 3. Run time and memory

gnomancer on each file, measured (`results/stage2-runs.json`):

| File | Seconds | Peak memory |
|---|---|---|
| 23andMe v5 (A, first run) | 236.9 | 1.2 GB |
| AncestryDNA (A) | 15.2 | 1.7 GB |
| 23andMe v5 (B) | 11.5 | 1.6 GB |
| 23andMe v3 (C, header restored) | 13.4 | 1.7 GB |
| 23andMe v2 (Corpas) | 66.2 | 1.2 GB |
| Whole genome with reference blocks (A, 19.1 M records) | 74.4 | 1.2 GB |
| Whole genome (B, C, Corpas) | 14.6 to 19.9 | 1.2 to 1.8 GB |

Without network waits a chip takes 11 to 15 s and a whole genome 15 to 75 s. The first run and the Corpas run were slow because of downloads made at run time (section 6).

## 4. Accuracy

### 4.1 Chip against the same person's whole genome (`scripts/compare_runs.py`, `results/stage3-concordance.json`)

| Chip | Marker panel | Chip ClinVar findings confirmed by the genome | PharmCAT same phenotype |
|---|---|---|---|
| A 23andMe v5 | 93/93 | 4/4 | 14/19 |
| A AncestryDNA | 81/83 | 3/12 | 13/19 |
| B 23andMe v5 | 92/92 | 1/1 | 16/19 |
| C 23andMe v3 | 90/91 | 1/38 | 16/18 |
| Corpas 23andMe v2 | 87/88 | 1/3 | 16/18 |
| Total | 443/447 (99.1%) | 10/58 (17%) | 75/93 (81%) |

All measured. Notes:

- Marker differences: on the AncestryDNA chip APOE rs429358 reads TT where the genome reads TC, so the chip misses an APOE e4 allele that the same person's 23andMe chip reads correctly; one CYP2D6 site differs on the same chip. The G6PD difference for C is an artefact: a male's single X allele was compared with a diploid "absent means reference" call. The Corpas CYP2B6 difference cannot be resolved from a variants-only genome file.
- ClinVar: 17% of chip findings are real, in line with the documented PPV below 16% for rare variants on SNP chips (Weedon et al., BMJ 2021). The old v3 chip produced 37 false findings out of 38; the two 23andMe v5 chips 0 out of 5.
- PharmCAT: most differences are ambiguity, not error. The chip types too few positions and returns several diplotypes, one of which is the genome's answer. Real errors: AncestryDNA CYP2C9 (*1/*3 intermediate, genome *2/*3 poor), AncestryDNA missing CFTR R117H, Corpas CYP2B6 (*1/*7 against *1/*1).

### 4.2 Ancestry (`scripts/ancestry_em.py`, `results/stage4-ancestry.json`)

ezancestry, run by gnomancer, called A and B "Puerto Rican" (AMR) from their 23andMe v5 chips while their genomes and the AncestryDNA chip say European (measured). 23andMe v5 carries only 30 of the 56 Kidd and 68 of the 128 Seldin markers ezancestry uses (measured).

Replacement: supervised admixture by EM against 1000 Genomes super-population frequencies on the 65,349 Omni sites that are also on the 23andMe v5 chip (every fourth site, MAF at least 1%). Frequencies from one half of the samples, tested on the other half (846 people), measured:

| Super-population | Most likely super-population correct |
|---|---|
| AFR | 98.8% |
| EAS | 100% |
| EUR | 100% |
| SAS | 100% |
| AMR (admixed) | 70.9%; mean 60% AMR and 25% EUR |

The real chips: A 85% EUR on both chips, B 90% EUR, C 81% EUR, each matching the genome; 0.3 to 0.6 s per person (measured). The Corpas v2 chip matched only 12 sites: it is on build 36 (estimate), which gnomancer lifts over through the Ensembl REST service.

### 4.3 Y haplogroup (`scripts/y_poznik.py`, `results/stage4-y.json`)

gnomancer produced no Y call for any file: yhaplo was not installed, and Yleaf needs reads, not a VCF (measured).

Replacement: nearest lineage. The person's Y alleles at the 1,280 sites of the Poznik set that are on 23andMe v5 are compared with the 1,244 men; the call is the longest common prefix of the three closest men's haplogroups. Tested leaving each man out, measured: major haplogroup letter right for 1,243 of 1,244, call equal to or an ancestor of the true haplogroup for 1,204 (96.8%), typical depth 7 characters (for example R1b1a2a). All 1,244 in 4.7 s. Person A: R1b1a2a1a2 from 23andMe, R1b1a2a1a2b1a1 from AncestryDNA, consistent.

A first attempt that walked the branch files as one tree reached only 53%: the eight branch files are the pages of the paper's figure, each built on its own subset of men, not clades.

### 4.4 mtDNA (`scripts/mt_haplogrep.py`, `results/stage4-mt.json`)

Haplogrep 3 on the full mtDNA of 2,534 1000 Genomes people gives the reference call; the same people restricted to a chip's mtDNA positions are classified again (measured):

| Chip positions | Identical | Equal or ancestor |
|---|---|---|
| 23andMe v5 (2,425) | 81.5% | 98.1% |
| AncestryDNA (163) | 5.7% | 34% (the measure undercounts merged names such as U2'3'4'7'8'9) |

Person A: 23andMe v5 and the genome both give K2b1a1a. Three of the four genome files carry no mtDNA.

### 4.5 Polygenic scores on chips (`scripts/pgs_chip.py`, `results/stage4-pgs.json`)

gnomancer computes its six bundled scores on whole genomes only. On chips, with missing variants filled with the European effect-allele frequency, measured:

- the chips type 13% to 28% of each score's variants;
- the chip percentile differs from the same person's genome percentile by 24 points on average (19 comparisons), within 10 points in 6;
- A's two chips disagree with each other (prostate: 29 against 58).

Small published scores are not reliable on chips without imputation; section 4.6 measures them with it.

### 4.6 Polygenic scores on imputed chips (`scripts/impute_pgs.py`, `results/stage5-imputation.json`)

Beagle 5.5 (`beagle.27Feb25.75f.jar`, GPL-3.0) with the 1000 Genomes phase 3 v5a reference (b37 bref3, 22 files, 6.6 GB, downloaded in 3 min 21 s with six parallel connections) imputes each chip; the six scores are then computed from the imputed dosages. Measured:

| Chip | Impute time | Peak memory |
|---|---|---|
| A 23andMe v5 | 133 s | 4.3 GB |
| A AncestryDNA | 130 s | 4.7 GB |
| B 23andMe v5 | 134 s | 4.6 GB |
| C 23andMe v3 | 172 s | 4.7 GB |

97% to 100% of each score's variants are found after imputation (13% to 28% before). Against the same person's genome, 19 comparisons: mean difference 7.3 percentile points (24 without imputation), median 4, 11 within 5, 12 within 10, 17 within 20, largest 25. In five bands of 20 points the chip and the genome agree 15 of 19 times; three of the four misses are a neighbouring band.

Listing the panel's alleles for the chip-to-VCF step (`unbref3`) is single-threaded: 252 s for all chromosomes with six in parallel. In the product this table ships with the reference instead.

Decision taken: scores are reported as five bands (very low below 20th percentile, low 20 to 40, average 40 to 60, high 60 to 80, very high above 80) for chips and genomes alike, with the reference population, the source (genome, or chip with imputation) and a note that a band is not a probability. The percentile itself is not given to the agent.

### 4.7 Other companies' files (`scripts/formats_check.py`, `results/stage6-formats.json`)

No public LivingDNA file exists on Open Humans; its format was checked with the `snps` test fixture (synthetic, 8 SNPs). Measured:

| File | `snps` reads | Markers on file | mtDNA | Y | Ancestry (EM) | gnomancer |
|---|---|---|---|---|---|---|
| FamilyTreeDNA 2022 | 608,586 SNPs, build 37 | 88/112 | none in file | none in file | 89.5% EUR | 11.6 s |
| MyHeritage 2026 (new `MHv1.0` header, GSA) | 609,210, male | 80/112 | none in file | R1b1a2a1a2 (1,844 sites) | 89% EUR | 10 s without ezancestry; 366 s with it |
| MyHeritage 2018 | 720,816, female | 34/112 | none in file | — | 90.5% EUR | 10.3 s without ezancestry; still running after 6 min with it |
| MyHeritage VCF converted by a third-party tool (REF is `N`) | 584,894 | 80/112 | none | none | — (the experiment's reader reads 0 rows) | 10.6 s |
| LivingDNA (fixture) | 8 | 0/112 | — | — | — | 7.4 s |

## 5. Problems found

1. Downloads at run time: the `snps` chip-cluster table (Zenodo, 14.6 MB), the ezancestry models and AISNP files (written to `~/.ezancestry`), an Ensembl REST lift-over for build-36 files, and ClinVar GRCh38 (200 MB) on the first whole genome. Each must come from the project mirror at a fixed version.
2. `snps` writes its cache to the working directory (`resources/`).
3. A 23andMe file whose column header was removed loads as zero SNPs; a missing header, not CRLF line ends, is the cause (measured).
4. ClinVar is downloaded as "latest", not a fixed release.
5. Haplogrep 3 is downloaded as the "linux" package; it is a Java program and runs on macOS too.
6. Haplogrep's launcher does not quote paths: a file name with a space fails.
7. Variants-only genome files cannot tell "same as reference" from "not called"; PharmCAT then assumes reference at 1,208 to 1,214 positions (measured). The A file's reference blocks avoid this.

8. ezancestry takes six minutes or more on MyHeritage files (measured); it is not used.
9. FamilyTreeDNA and MyHeritage files carry no mtDNA, so no maternal haplogroup can come from them; FamilyTreeDNA carries no Y either.
10. Open Humans download keys rotate between listings; only the page offset of each file can be cached.

## 6. Reproduce

```bash
python3 scripts/fetch_data.py
scripts/setup_tools.sh
scripts/run_gnomancer.sh
python3 scripts/compare_runs.py
data/venv/bin/python scripts/ancestry_em.py
data/venv/bin/python scripts/y_poznik.py
data/venv/bin/python scripts/mt_haplogrep.py
data/venv/bin/python scripts/pgs_chip.py
scripts/fetch_panel.sh
data/venv/bin/python scripts/impute_pgs.py
data/venv/bin/python scripts/formats_check.py
```

`fetch_data.py` downloads 4.7 GB (measured); interrupted downloads resume. Open Humans has no working filter in its public-data API, so the first run lists all public files once (about 15 minutes) and caches the download links in `data/openhumans/listing.json`; the 1000 Genomes chip file comes from the project's AWS mirror, about seven times faster than the EBI server. `setup_tools.sh` installs the tools of section 2 under `data/` (macOS arm64 Java; yhaplo is skipped).
