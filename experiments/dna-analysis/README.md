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
| FLARE | 0.6.1 | Regional ancestry from phased haplotypes | Apache-2.0 | 0.5 MB (measured) |
| AADR | v66.p1, Human Origins set | Regional ancestry reference, archaic genomes | CC0 | 4.0 GB genotypes; 357 MB as a phased reference (measured) |
| YFull YTree and Yleaf positions | v14.06.00; Yleaf `new_positions_hg19.txt` | Y tree | CC BY 4.0; GPL-3.0 | 15 + 9.5 MB (measured) |
| GWAS Catalog, GenCC, PharmGKB | 2026-12-08; current; 2025-07-05 | Notable variants, recessive genes, drug annotations | EMBL-EBI terms; CC0; CC BY-SA 4.0 with added terms | 756 MB unpacked; 28 MB; 12 MB (measured) |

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

### 4.8 Which polygenic scores (`scripts/pgs_select.py`, `results/pgs-traits-clean.tsv`)

From the PGS Catalog (7,037 scores, 24,088 performance records), a score is kept when its licence allows reuse and at least one evaluation used cohorts disjoint from the score's development cohorts. One score per trait, after merging synonyms. Only metrics that describe the score itself count: incremental or partial R², R² from a model without biological covariates (principal components and genotyping batch do not count as biological), and AUC; percentages are divided by 100; odds ratios of unknown scale are not converted. Measured traits prefer R², diseases AUC. Measured:

| Step | Traits |
|---|---|
| Independently evaluated | 290 |
| After merging synonyms | 229 |
| With a metric attributable to the score | 165: 49 strong, 55 moderate, 61 weak |

Grades: strong AUC ≥ 0.75 or R² ≥ 0.10, moderate AUC ≥ 0.65 or R² ≥ 0.03, weak below. 30 AUCs come from models that list age, sex or similar covariates and are flagged; AUCs whose covariates are not reported may still be inflated (coronary artery disease 0.86 and type 2 diabetes 0.87 are above the 0.6 to 0.7 usually reported for a score alone, estimate). An earlier version graded 214 traits; it took full-model R², read "ΔR² (%) 0.62" as 0.62 and converted odds ratios of unknown scale, and is replaced.

### 4.9 Notable single variants (`scripts/gwas_select.py`, `results/gwas-notable-variants.tsv`)

GWAS Catalog release of 2026-12-08: 1,213,683 associations. Kept: single SNP, known risk allele, p < 5×10⁻⁸, a study with a replication sample (study level, not proof that this SNP replicated), an odds ratio with a 95% interval that contains the estimate, excludes 1 and spans at most a tenfold range, and an odds ratio of at least 1.5 (2 and above is strong). Betas are not used: their units vary by study and are mostly unstated; the median of the betas first labelled "per SD" was 6.6, which cannot be a per-SD effect. Measured: 804 associations, 263 traits, 646 variants, 345 strong and 459 moderate, 201 traits without a polygenic score.

### 4.10 Carrier status (`scripts/carrier_select.py`, `results/carrier-genes.tsv`, `results/stage7-carrier.json`)

GenCC (CC0) gives 3,431 genes with autosomal recessive or X-linked inheritance at moderate evidence or better; 630 of them also have a dominant condition. ClinVar holds 252,098 pathogenic or likely pathogenic records with at least one star in them (zero-star records, 7.6%, are dropped: 37% come only from OMIM, almost none has a frequency, and the only one found in the four genomes, TUBB8 in two unrelated people, looks false). Sites must be matched by position: chips name many sites with internal ids (`i5000…`). On the chips, measured:

| Call | Confirmed by the same person's genome |
|---|---|
| One copy, autosome | 9 of 11 |
| Two copies of a rare variant | 0 of 30 |
| Male X | 0 of 4 |

A carrier is one copy on an autosome or a female X; two copies and male X calls are reported with ClinVar as likely chip errors. The 23andMe v5 chip saw 4 of person A's 8 carrier findings.

### 4.11 Drug response beyond PharmCAT (`scripts/pgx_select.py`, `results/stage8-pgx.json`)

PharmGKB clinical annotations (2025-07-05, the newest the API serves; CC BY-SA 4.0 with added terms): levels 1A to 3 kept, 4,878 annotations, 1,075 genes, 852 drugs; level 4 (case reports, in vitro) dropped. PharmCAT already covers 309 of the 311 level 1A annotations; levels 1B to 2B add 33 outside its genes (NAT2, APOE, F5, MTHFR, ALDH2, HLA-C, HLA-DRB1 and others). PharmGKB genotypes are on the chips' strand at 99.9% of typed sites, and the chips agree with the genome at 711/711 (23andMe v5) and 662/675 (AncestryDNA) variant sites, measured. The derived table is not committed because of its share-alike terms.

### 4.12 Finer ancestry (`scripts/ancestry_pops.py`, `ancestry_aadr.py`, `ancestry_regions.py`, `ancestry_flare.py`)

Reference: the AADR v66 Human Origins set (CC0), 4,503 present-day people in 511 groups; its genotypes read here match 1000 Genomes frequencies at r = 0.97 to 0.99 (Yoruba, Han, French). Half of each group is the reference, the other half the test. Measured:

| Method | Units | Top unit correct | Mean share given to the true unit |
|---|---|---|---|
| Supervised EM, 1000 Genomes Omni | 19 populations | 63 to 69% for CEU and GBR, 100% for distinct ones | — |
| Supervised EM, AADR | 154 groups | 60% (Turkish 9%) | 0.09 |
| Supervised EM, AADR | 21 regions | 83% on chip sites, 82% on all 452,448 sites | about 0.3 |
| FLARE 0.6.1 on Beagle-phased AADR | 21 regions | 82.5% | 0.66 |

Supervised EM finds the nearest region but spreads the shares across neighbours, and more sites do not help; FLARE keeps the accuracy and makes the shares usable (Russian 84% Eastern Europe, Georgian 82% Anatolia and Caucasus, Turkish 43% Anatolia and Caucasus with 17% Southern Europe and 8% Iran). Weak regions: Iran 32%, Central Asia 30%, East Africa 31%, Volga and Urals 59%; part of this comes from admixed groups (Uzbek, Kazakh, Tatar, Turkish) used as references, which FLARE's documentation advises against. Phasing 3,139 people took 57 min and FLARE on 1,545 test people 56 min with 7 parallel runs; the run time for one person was not measured.

### 4.13 Y haplogroup on a larger tree (`scripts/y_yfull.py`, `results/stage11-y-yfull.json`)

YFull YTree v14.06.00 (CC BY 4.0, 69,676 nodes) with Yleaf's position table (GPL-3.0, 243,469 sites). A node is called when its path has at least 90% derived alleles; among those the path score derived − 2 × ancestral decides, then depth. Against the Poznik calls of 1,183 men, measured: 1,181 consistent on the 60,555 panel sites (6.4 levels deeper on average) and 1,178 on the 23andMe v5 sites (2 levels deeper). The Poznik tree used in 4.3 has 223 distinct haplogroups.

### 4.14 Neanderthal ancestry and runs of homozygosity (`scripts/neanderthal_f4.py`, `scripts/roh_check.py`)

Neanderthal share by the f4 ratio f4(Altai, Chimp; X, Mbuti) / f4(Altai, Chimp; Vindija, Mbuti) on the AADR sites, measured on 128 people: Europeans and West Asians 1.7 to 1.9%, East Asians 1.9 to 2.1%, Papuans 2.8%, Africans about 0, with a per-person standard error near 0.4 points. On the 51,526 sites shared with a 23andMe v5 chip the error is about 1 point and the estimates fall (correlation with the full-site value 0.64), so a chip needs imputation first; not yet measured.

Runs of homozygosity (gnomancer's scan, at least 3 Mb and 150 SNPs) on 84 people from 14 groups with known high homozygosity: totals on AncestryDNA sites correlate with all-site totals at r = 0.975 (93% of the length), on the 23andMe v5 overlap at 0.92 (67%). Person B's chip shows two runs, at about 40 SNPs per Mb, that the genome does not; person C's two runs, at about 330 SNPs per Mb, are in the genome too.

### 4.15 Diet and sport

The marker panel covers caffeine metabolism, lactase persistence, bitter taste, MTHFR, hemochromatosis, ALDH2, ADH1B, ACTN3 and celiac HLA tags. The PGS Catalog has scores for lean mass, grip strength, coffee intake, ferritin, vitamin B12 and heart rate, but none evaluated in independent cohorts, so none is kept.

### 4.16 Checks before the integration

Measured on the real chip-genome pairs and the AADR panel:

- FLARE with the final reference (2,811 people, 20 regions, admixed groups left out): 86.6% of 477 test people in their region, mean share of the true region 0.705 (`results/stage14-flare-validation.json`). Admixed groups come out as mixtures (Turkish: 38% Anatolia and Caucasus, 16% Southern Europe, 13% Iran, 11% Arabia).
- FLARE for one person: without a model file FLARE re-estimates its parameters from reference haplotypes on every run (about 190 s on chromosome 1 whatever the number of people); with the parameters estimated once into `flare.model`, the reference in bref3 and seven chromosomes at a time, a whole genome takes 22 s to prepare and 15 s (files cached) to 55 s (first read) in FLARE, with the same shares as the text reference (`scripts/flare_pack.py`).
- Neanderthal share: person A's imputed chips give 1.75% and 1.59% against 1.69 ± 0.44% from the genome; raw chips give 0.13% and 0.47% (`results/stage15-neanderthal-chips.json`).
- Y: both of A's chips call R-L20 like the genome. B is female; a variants-only genome read with absent sites as reference gives her the reference's own Y lineage, so Y needs a sex call first (`results/stage16-y-pairs.json`).
- Runs of homozygosity: runs spanning centromeres were artefacts; breaking runs at gaps over 1 Mb (PLINK's default) makes the raw chips match the genomes exactly (`results/stage17-roh-pairs.json`).
- Lift-over uses Ensembl's chain files; UCSC's are licensed for non-commercial use only.

The data pack is in the mirror at commit `8b1b312467e6c6dfc088f390a6128a0a72fb424d`: 106 files, 1.14 GB, each checked by SHA-256 after upload.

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
11. The AADR genotype file is transposed packed EIGENSTRAT (`TGENO`) with a 48-byte header, not one header record; reading it with a record-sized header gives genotypes uncorrelated with 1000 Genomes (r = 0.01, measured).
12. gnomancer's chip ClinVar scan matches by position and reports genotypes from chip probes that the raw file lists under internal ids; most of its false chip findings are rare homozygous calls (4.10).

## 6. Rules for the integration

Decided with the project owner on 2026-12-10:

- One upload area for every format in 4.7 and whole-genome VCF on GRCh37 or GRCh38; several files per person may be kept, and every answer uses the best source and says which one. Each file can be deleted on its own, together with everything derived from it; the best source is then chosen again from the rest. A deleted file can be uploaded again, and any file can be analysed again on request.
- The raw file goes into the engram; the analysis runs once in the background at low priority, the results are stored structured, and a new data-package version triggers a new analysis. No network at run time: every program comes from its official pinned URL, every data file from the project mirror at a fixed commit with SHA-256.
- A download panel on the DNA page fetches the whole package before the first upload; the PharmGKB licence is shown there.
- Sections and methods: marker panel (gnomancer data), ClinVar, carrier status (4.10), drug response (PharmCAT plus PharmGKB 1A to 3), notable variants (4.9), polygenic scores (4.8, imputed on chips, 5 bands: very low < 20, low 20 to 40, average 40 to 60, high 60 to 80, very high > 80, the same for chips and genomes; no percentile reaches the agent), continental ancestry (EM, 5 super-populations), regional ancestry (FLARE, 21 regions, with the weak regions noted), mtDNA (Haplogrep 3), Y (4.13), Neanderthal share (4.14, genomes and imputed chips), runs of homozygosity (4.14, sparse stretches excluded).
- ClinVar is a pinned snapshot in the mirror, renewed with app releases; a new snapshot re-analyses the DNA and the agent sees reclassified findings.
- The clone may discuss health with anyone. Sensitive traits are included when a usable score exists.
- Six read-only, paginated tools, the same in chat, MCP and the OpenAI-compatible API, each switchable in Tools: `dna_overview`, `dna_traits`, `dna_health_risks`, `dna_clinvar`, `dna_drug_response`, `dna_lookup`.
- The DNA page is the last item of the Engram submenu. The brain region comes last, after everything else.

## 7. Reproduce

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
data/venv/bin/python scripts/pgs_select.py
data/venv/bin/python scripts/gwas_select.py
data/venv/bin/python scripts/carrier_select.py
data/venv/bin/python scripts/pgx_select.py
data/venv/bin/python scripts/ancestry_pops.py
data/venv/bin/python scripts/ancestry_aadr.py
data/venv/bin/python scripts/ancestry_regions.py chip
data/venv/bin/python scripts/ancestry_flare.py
data/venv/bin/python scripts/y_yfull.py
data/venv/bin/python scripts/neanderthal_f4.py
data/venv/bin/python scripts/roh_check.py
```

Sections 4.8 to 4.15 read files that `fetch_data.py` does not fetch; download them into the folders named:

| Folder under `data/` | Files | Source |
|---|---|---|
| `pgs-catalog/` | written by `pgs_select.py` | PGS Catalog REST API |
| `gwas/` | `gwas-catalog-associations_ontology-annotated-full.zip` | ftp.ebi.ac.uk/pub/databases/gwas/releases/latest |
| `carrier/` | `gencc.tsv`, `submission_summary.txt.gz` | search.thegencc.org/download, ftp.ncbi.nlm.nih.gov/pub/clinvar/tab_delimited |
| `pgx/ca/` | `clinicalAnnotations.zip`, unpacked | api.clinpgx.org/v1/download/file/data/clinicalAnnotations.zip |
| `aadr/` | `v66.p1_HO.aadr.patch.PUB.{geno,ind,snp}`, `v66.p1_HO.aadr.PUB.anno` | Harvard Dataverse doi:10.7910/DVN/FFIDCW |
| `tools/flare/` | `flare.jar` 0.6.1, SHA-256 `1d8a37e57a4f6f81331806a016e4e691efa93fc2a8a4db097c4cd67e1c0fb31d` | faculty.washington.edu/browning/flare.jar |
| `ytree/` | `current_tree.json` (v14.06.00), `new_positions_hg19.txt` | github.com/YFullTeam/YTree, github.com/genid/Yleaf `yleaf/data/hg19` |

`fetch_data.py` downloads 4.7 GB (measured); interrupted downloads resume. Open Humans has no working filter in its public-data API, so the first run lists all public files once (about 15 minutes) and caches the download links in `data/openhumans/listing.json`; the 1000 Genomes chip file comes from the project's AWS mirror, about seven times faster than the EBI server. `setup_tools.sh` installs the tools of section 2 under `data/` (macOS arm64 Java; yhaplo is skipped).
