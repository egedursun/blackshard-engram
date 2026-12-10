import csv
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "data" / "gwas" / "gwas-catalog-download-associations-alt-full.tsv"
PGS = ROOT / "results" / "pgs-traits-clean.tsv"
OUT = ROOT / "results" / "gwas-notable-variants.tsv"
BETA_UNITS = "increase|decrease|unit|sd|cm|kg|mmol|mg|%"
SD_UNITS = r"\bsd\b|s\.d\.|standard deviation|z-score|z score"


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
    ok["kind"] = ci.str.contains(BETA_UNITS).map({True: "beta", False: "OR"})
    sd = ci.str.contains(SD_UNITS)
    odds = (ok["kind"] == "OR") & ((ok["effect"] >= 1.5) | (ok["effect"] <= 1 / 1.5))
    beta = (ok["kind"] == "beta") & sd & (ok["effect"].abs() >= 0.2)
    notable = ok[odds | beta].copy()
    big = notable["effect"].where(notable["kind"] == "beta", notable["effect"].map(lambda v: max(v, 1 / v)))
    notable["strength"] = [("strong" if (k == "OR" and v >= 2) or (k == "beta" and v >= 0.5) else "moderate") for k, v in zip(notable["kind"], big.abs())]
    pgs = {r[k].lower() for r in csv.DictReader(open(PGS), delimiter="\t") for k in ("trait", "source_trait")}
    notable["has_pgs"] = notable["MAPPED_TRAIT"].fillna("").str.lower().isin(pgs)
    notable["risk_allele"] = notable["STRONGEST SNP-RISK ALLELE"].str.split("-").str[-1]
    cols = ["MAPPED_TRAIT", "SNPS", "risk_allele", "kind", "effect", "95% CI (TEXT)", "P-VALUE", "strength", "has_pgs", "CHR_ID", "CHR_POS", "MAPPED_GENE", "STUDY ACCESSION", "PUBMEDID"]
    notable[cols].sort_values(["MAPPED_TRAIT", "SNPS"]).to_csv(OUT, sep="\t", index=False)
    print(len(notable), "associations,", notable["MAPPED_TRAIT"].nunique(), "traits,", notable["SNPS"].nunique(), "variants")
    print(notable["strength"].value_counts().to_dict(), "| without a polygenic score:", notable.loc[~notable["has_pgs"], "MAPPED_TRAIT"].nunique(), "traits")


if __name__ == "__main__":
    main()
