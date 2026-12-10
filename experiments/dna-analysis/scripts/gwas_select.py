import csv
import re
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "data" / "gwas" / "gwas-catalog-download-associations-alt-full.tsv"
PGS = ROOT / "results" / "pgs-traits-clean.tsv"
OUT = ROOT / "results" / "gwas-notable-variants.tsv"
BETA_UNITS = "increase|decrease|unit|sd|cm|kg|mmol|mg|%"
MEASURED = "measurement|level|volume|count|amount|height|density|thickness|quantity"
NUMBER = r"\d*\.?\d+(?:[eE][-+]?\d+)?"
MAX_CI_SPREAD = 10


def interval(text):
    found = re.findall(NUMBER, str(text))
    return (float(found[0]), float(found[1])) if len(found) >= 2 else (None, None)


def consistent(effect, low, high):
    if low is None or low <= 0 or (low <= 1 <= high):
        return False
    return low * 0.98 <= effect <= high * 1.02 and high / low <= MAX_CI_SPREAD


def main():
    df = pd.read_csv(SOURCE, sep="\t", dtype=str, low_memory=False)
    keep = (
        df["SNPS"].fillna("").str.match(r"^rs\d+$")
        & df["STRONGEST SNP-RISK ALLELE"].fillna("").str.match(r"^rs\d+-[ACGT]$")
        & (pd.to_numeric(df["P-VALUE"], errors="coerce") < 5e-8)
        & (df["REPLICATION SAMPLE SIZE"].fillna("").str.strip().replace({"NA": "", "N/A": ""}) != "")
        & pd.to_numeric(df["OR or BETA"], errors="coerce").notna()
    )
    ok = df[keep].copy()
    ok["effect"] = pd.to_numeric(ok["OR or BETA"])
    ci = ok["95% CI (TEXT)"].fillna("").str.lower()
    odds = ok[~ci.str.contains(BETA_UNITS) & ~ok["MAPPED_TRAIT"].fillna("").str.contains(MEASURED, case=False)].copy()
    bounds = odds["95% CI (TEXT)"].map(interval)
    odds = odds[[consistent(e, lo, hi) for e, (lo, hi) in zip(odds["effect"], bounds)]]
    big = odds["effect"].map(lambda v: max(v, 1 / v))
    notable = odds[big >= 1.5].copy()
    notable["strength"] = big[big >= 1.5].map(lambda v: "strong" if v >= 2 else "moderate")
    pgs = {r[k].lower() for r in csv.DictReader(open(PGS), delimiter="\t") for k in ("trait", "source_trait")}
    notable["has_pgs"] = notable["MAPPED_TRAIT"].fillna("").str.lower().isin(pgs)
    notable["risk_allele"] = notable["STRONGEST SNP-RISK ALLELE"].str.split("-").str[-1]
    cols = ["MAPPED_TRAIT", "SNPS", "risk_allele", "effect", "95% CI (TEXT)", "P-VALUE", "strength", "has_pgs", "CHR_ID", "CHR_POS", "MAPPED_GENE", "STUDY ACCESSION", "PUBMEDID"]
    notable[cols].sort_values(["MAPPED_TRAIT", "SNPS"]).to_csv(OUT, sep="\t", index=False)
    print(len(notable), "associations,", notable["MAPPED_TRAIT"].nunique(), "traits,", notable["SNPS"].nunique(), "variants")
    print(notable["strength"].value_counts().to_dict(), "| without a polygenic score:", notable.loc[~notable["has_pgs"], "MAPPED_TRAIT"].nunique(), "traits")


if __name__ == "__main__":
    main()
