import csv
import json
import math
import re
import statistics
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "pgs-catalog"
OUT = ROOT / "results" / "pgs-traits-clean.tsv"
API = "https://www.pgscatalog.org/rest"

MERGE = {
    "breast carcinoma": "breast cancer",
    "cervical carcinoma": "cervical cancer",
    "colorectal carcinoma": "colorectal cancer",
    "lung carcinoma": "lung cancer",
    "tracheal cancer": "lung cancer",
    "respiratory system cancer": "lung cancer",
    "ovarian carcinoma": "ovarian cancer",
    "prostate carcinoma": "prostate cancer",
    "renal carcinoma": "kidney cancer",
    "renal cell carcinoma": "kidney cancer",
    "urinary bladder carcinoma": "urinary bladder cancer",
    "uterine carcinoma": "endometrial carcinoma",
    "uterine corpus cancer": "endometrial carcinoma",
    "skin carcinoma": "skin cancer",
    "cutaneous melanoma": "melanoma",
    "brain neoplasm": "brain cancer",
    "pancreatic neoplasm": "exocrine pancreatic carcinoma",
    "B-cell chronic lymphocytic leukemia": "chronic lymphocytic leukemia/small lymphocytic lymphoma",
    "benign": "thyroid gland carcinoma",
    "open-angle glaucoma": "glaucoma",
    "enthesitis-related juvenile idiopathic arthritis": "juvenile idiopathic arthritis",
    "oligoarticular juvenile idiopathic arthritis": "juvenile idiopathic arthritis",
    "rheumatoid factor-negative juvenile idiopathic arthritis": "juvenile idiopathic arthritis",
    "obstructive sleep apnea syndrome": "sleep apnea syndrome",
    "presbycusis": "hearing loss disorder",
    "alcohol dependence measurement": "alcohol dependence",
    "alcohol consumption characteristic": "alcohol drinking",
    "congestive heart failure": "heart failure",
    "Ischemic stroke": "stroke disorder",
    "late-onset Alzheimer's disease": "Alzheimer disease",
    "bipolar I disorder": "bipolar disorder",
    "bipolar II disorder": "bipolar disorder",
    "depressive disorder": "major depressive disorder",
    "recurrent": "major depressive disorder",
    "depressive symptom measurement": "major depressive disorder",
    "seeing a general practitioner for nerves, anxiety, tension or depression, self-reported": "major depressive disorder",
    "seeing a psychiatrist for nerves, anxiety, tension or depression, self-reported": "major depressive disorder",
    "ACPA-negative rheumatoid arthritis": "rheumatoid arthritis",
    "ACPA-positive rheumatoid arthritis": "rheumatoid arthritis",
    "Eczematoid dermatitis": "atopic eczema",
    "cholelithiasis": "gallstones",
    "dentate gyrus volume": "hippocampal volume",
    "hippocampal amigdala transition area volume": "hippocampal volume",
    "hippocampal CA1 volume": "hippocampal volume",
    "hippocampal CA3 volume": "hippocampal volume",
    "hippocampal CA4 volume": "hippocampal volume",
    "hippocampal fissure volume": "hippocampal volume",
    "hippocampal formation volume": "hippocampal volume",
    "hippocampus fimbria volume": "hippocampal volume",
    "hippocampus molecular layer volume": "hippocampal volume",
    "parasubiculum volume": "hippocampal volume",
    "presubiculum volume": "hippocampal volume",
    "subiculum volume": "hippocampal volume",
    "reticulocyte amount": "reticulocyte count",
    "urinary microalbumin measurement": "urinary albumin to creatinine ratio",
    "Moderate albuminuria": "urinary albumin to creatinine ratio",
    "glucose measurement": "blood glucose amount",
    "smoking status measurement": "smoking initiation",
    "adipose amount": "body fat percentage",
    "short sleep": "sleep duration trait",
    "docosahexaenoic acid to total fatty acids percentage": "docosahexaenoic acid measurement",
}

RENAME = {
    "digestive system carcinoma": "upper gastrointestinal cancer",
    "cancer": "any cancer",
}


def get(url):
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=180) as r:
                return json.load(r)
        except Exception:
            time.sleep(5)
    sys.exit(f"failed: {url}")


def all_pages(path):
    out, url = [], f"{API}/{path}?limit=250"
    while url:
        page = get(url)
        out += page["results"]
        url = page.get("next")
    return out


def cached(name, path):
    file = CACHE / f"{name}.json"
    if not file.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        file.write_text(json.dumps(all_pages(path)))
    return json.loads(file.read_text())


def licensed(score):
    text = (score.get("license") or "").lower()
    return not any(k in text for k in ("non-commercial", "noncommercial", "by-nc", "no derivatives", "-nd", "academic", "research use", "commercial purposes"))


def cohorts(samples):
    return {c.get("name_short") for s in samples or [] for c in s.get("cohorts") or []}


def trait_of(score):
    return (score.get("trait_efo") or [{}])[0].get("label") or score.get("trait_reported")


R2_NAMES = ("R2", "R²", "R^2", "R-squared", "variance explained")
R_NAMES = ("partial-r", "Spearman", "Correlation", "(r)")
INCREMENTAL = ("incremental", "∆", "Δ", "difference", "partial", "by the prs", "by the pgs", "only by")
PERCENT = ("%", "*100", "percent")
EXTREME = ("top", "bottom", "vs", "quartile", "quintile", "decile", "%")


def as_fraction(value, names=""):
    if any(k in names.lower() for k in PERCENT):
        return value / 100
    return value / 100 if 1 < value <= 100 else value


TECHNICAL = re.compile(r"(principal|\bpcs?\b|\bpc ?\d|\bpcs? ?\d|ancestry|batch|array|genotyp|cent(re|er)|chip|platform|site|cohort|study|^\s*(none|na|n/a|0)?\s*$)", re.I)


def covariates(perf):
    text = (perf.get("covariates") or "").strip()
    parts = [p for p in re.split(r",|;|\band\b|\+", text) if p.strip()]
    return any(not TECHNICAL.search(p) for p in parts)


def metric(perf, binary=True):
    m = perf.get("performance_metrics") or {}
    entries = m.get("class_acc", []) + m.get("othermetrics", []) + m.get("effect_sizes", [])
    auc, r2_plain, r2_own, odds = [], [], [], []
    for x in entries:
        value = x.get("estimate")
        if value is None:
            continue
        short, long = x.get("name_short") or "", x.get("name_long") or ""
        names = f"{short} {long}"
        if short in ("AUROC", "AUC", "C-index") and 0.4 <= value <= 1:
            auc.append(max(value, 0.5))
        elif any(k in names for k in R2_NAMES):
            v = as_fraction(value, names)
            if 0 <= v <= 0.7:
                (r2_own if any(k in names.lower() for k in INCREMENTAL) else r2_plain).append(v)
        elif any(k in names for k in R_NAMES):
            v = as_fraction(abs(value), names) ** 2
            if v <= 0.7:
                r2_own.append(v)
        elif short in ("OR", "HR") and not any(k in long for k in EXTREME) and 0.05 < value < 20 and value != 1:
            odds.append(max(value, 1 / value))
    r2 = r2_own or ([] if covariates(perf) else r2_plain)
    if odds and binary:
        log = math.log(max(odds))
        auc = [min(v, 0.5 * (1 + math.erf(log / 2))) for v in auc]
        r2 = [min(v, log * log / (math.pi ** 2 / 3 + log * log)) for v in r2]
    if auc:
        return "AUC", max(auc)
    if r2:
        return "R2", max(r2)
    return "unspecified", None


def strength(kind, value):
    if kind == "R2":
        return "strong" if value >= 0.10 else "moderate" if value >= 0.03 else "weak"
    return "strong" if value >= 0.75 else "moderate" if value >= 0.65 else "weak"


def main():
    scores = {s["id"]: s for s in cached("scores", "score/all")}
    perfs = cached("performance", "performance/all")
    categories = {t["label"]: (t.get("trait_categories") or ["Other"])[0] for t in cached("traits", "trait/all")}
    found = {}
    for perf in perfs:
        score = scores.get(perf["associated_pgs_id"])
        if not score or not licensed(score):
            continue
        dev = cohorts(score.get("samples_variants")) | cohorts(score.get("samples_training"))
        ev = cohorts((perf.get("sampleset") or {}).get("samples"))
        if not ev or not dev or not ev.isdisjoint(dev):
            continue
        trait = trait_of(score)
        measured = "measurement" in categories.get(trait, "").lower() or "measurement" in (trait or "").lower()
        kind, value = metric(perf, binary=not measured)
        if kind == "unspecified":
            continue
        ancestry = {s.get("ancestry_broad") for s in perf["sampleset"]["samples"] if s.get("ancestry_broad")}
        found.setdefault(score["id"], []).append((kind, value, kind == "AUC" and covariates(perf), ancestry))
    best = {}
    for pgs, evaluations in found.items():
        score = scores[pgs]
        trait = trait_of(score)
        key = MERGE.get(trait, trait)
        measured = "measurement" in categories.get(trait, "").lower() or "measurement" in (trait or "").lower()
        order = {"R2": 2, "AUC": 1} if measured else {"AUC": 2, "R2": 1}
        kind = max({e[0] for e in evaluations}, key=order.get)
        same = [e for e in evaluations if e[0] == kind]
        clean = [e for e in same if not e[2]]
        chosen = clean or same
        adjusted = not clean
        value = float(statistics.median(e[1] for e in chosen))
        tier = {"strong": 3, "moderate": 2, "weak": 1}[strength(kind, value)]
        rank = (not adjusted, order[kind], tier, value, len(chosen))
        ancestry = sorted(set().union(*(e[3] for e in chosen)))
        if key not in best or rank > best[key]["rank"]:
            best[key] = {"rank": rank, "adjusted": adjusted, "evaluations": len(chosen), "trait": RENAME.get(key, key), "category": categories.get(key, categories.get(trait, "Other")), "pgs": pgs, "variants": score.get("variants_number"), "metric": kind, "value": value, "ancestry": ", ".join(ancestry), "source_trait": trait}
    rows = sorted(best.values(), key=lambda r: (r["category"], r["trait"].lower()))
    with open(OUT, "w", newline="") as f:
        w = csv.writer(f, delimiter="\t")
        w.writerow(["category", "trait", "pgs_id", "variants", "metric", "value", "strength", "eval_ancestry", "source_trait", "auc_includes_covariates", "evaluations"])
        for r in rows:
            w.writerow([r["category"], r["trait"], r["pgs"], r["variants"], r["metric"], round(r["value"], 3), strength(r["metric"], r["value"]), r["ancestry"], r["source_trait"], r["adjusted"], r["evaluations"]])
    print(len(rows))


if __name__ == "__main__":
    main()
