import json
import multiprocessing as mp
import os
import sys
import time
from collections import Counter
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ancestry_aadr as aadr
import ancestry_em as base

ROOT = Path(__file__).resolve().parent.parent
REGIONS = {
    "West Africa": "Yoruba YRI Mandenka",
    "Central and Southern African foragers": "Biaka Mbuti Khomani",
    "East and Southeast Africa": "Masai Somali Ndau_Bajun Faza_Bajun Jomvu_Mjomvu Malawi_Tumbuka Malawi_Chewa",
    "North Africa": "Mozabite Moroccan Egyptian",
    "Arabia": "Yemeni_Desert2-2 Yemeni_Highlands Yemeni_Northwest Yemeni_Desert Emirati BedouinA BedouinB",
    "Levant": "Druze Palestinian Lebanese_Muslim",
    "Anatolia and Caucasus": "Turkish Georgian Armenian Assyrian Azeri Adygei Balkar Karachai Ossetian Ingushian Lak Tabasaran Nogai_Stavropol",
    "Iran": "Iranian Iranian_Zoroastrian Iranian_Non_Zoroastrian",
    "South Asia": "Kalash Pathan Burusho Sindhi_Pakistan Balochi Brahui Makrani Kusunda",
    "Central Asia": "Kazakh Uzbek Tajik Karakalpak Kyrgyz_China Uyghur Dungan Hazara",
    "Southern Europe": "Spanish Basque Sardinian Italian_North Italian_Central Italian_South Sicilian Greek Greek_WGA",
    "Northwestern Europe": "French English Orcadian Icelandic Norwegian",
    "Eastern Europe": "Russian Belarusian Ukrainian Lithuanian Estonian Czech Hungarian Moldavian Romanian Bulgarian Serbian_Serb Mordovian Veps Karelian",
    "Volga and Urals": "Tatar_Kazan Tatar_Mishar Tatar_Astrakhan Bashkir Chuvash Udmurt Komi_Zyrian",
    "Mongolia and South Siberia": "Mongol Buryat Khamnegan Kalmyk Tuvinian Altaian Tubalar Tofalar Khakass Tatar_Siberian",
    "North Siberia": "Yukagir_Tundra Yakut Ulchi Nanai Nivh Ket Selkup Khanty Nganasan Chukchi Eskimo_Naukan",
    "East Asia": "Han Japanese Miao Tujia She Tu Bonan Yugur Ami",
    "Tibet": "Tibetan Qiang",
    "Southeast Asia": "Dai Dong Maonan Mulam Zhuang Lao Burmese Thai Khmer Kinh_Vietnamese Dusun Hmong Akha Mlabri Karen_Sgaw Kuy_Suay Mon Tai_Lue Htin_Mal",
    "Oceania": "Papuan Nasioi Micronesian",
    "Americas": "Karitiana Pima Mixtec Mixe Mayan Zapotec",
}
REGION_OF = {g: r for r, groups in REGIONS.items() for g in groups.split()}
SHARED = {}


def test_one(j):
    q, _ = base.em(SHARED["genotypes"][:, j], SHARED["p"])
    return j, q


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "chip"
    out = ROOT / "results" / f"stage9-ancestry-regions-{mode}.json"
    chips = {name: base.read_chip(base.DATA / path) for name, path in base.CHIPS.items() if "Corpas" not in name}
    groups = {k: v for k, v in aadr.modern_groups().items() if v[0] in REGION_OF}
    unmapped = sorted({v[0] for v in aadr.modern_groups().values()} - set(REGION_OF))
    if mode == "chip":
        sites_filter = set(chips["A 23andMe v5"])
    else:
        sites_filter = {(l.split()[1], int(l.split()[3])) for l in open(f"{aadr.PREFIX}.snp")}
    samples, sites, genotypes = aadr.read_geno(sites_filter, set(groups))
    ok = (genotypes >= 0).mean(1) >= 0.9
    af = np.where(genotypes >= 0, genotypes, 0).sum(1) / (2 * np.maximum((genotypes >= 0).sum(1), 1))
    keep = ok & (af >= 0.01) & (af <= 0.99)
    genotypes, sites = genotypes[keep], [s for s, k in zip(sites, keep) if k]
    group = np.array([groups[s][0] for s in samples])
    labels = np.array([REGION_OF[g] for g in group])
    names = list(REGIONS)
    train = np.zeros(len(labels), dtype=bool)
    for g in set(group):
        idx = np.where(group == g)[0]
        train[idx[::2]] = True
    SHARED.update(genotypes=genotypes, p=aadr.freqs(genotypes[:, train], labels[train], names))
    started = time.time()
    with mp.get_context("fork").Pool(os.cpu_count() - 1) as pool:
        results = pool.map(test_one, np.where(~train)[0].tolist(), chunksize=4)
    seconds = time.time() - started
    per, conf, share = {n: Counter() for n in names}, {n: Counter() for n in names}, {n: [] for n in names}
    by_group = {}
    for j, q in results:
        truth, top = labels[j], names[int(q.argmax())]
        per[truth]["n"] += 1
        per[truth]["top"] += top == truth
        share[truth].append(float(q[names.index(truth)]))
        if top != truth:
            conf[truth][top] += 1
        by_group.setdefault(group[j], []).append({names[k]: float(v) for k, v in enumerate(q) if v >= 0.05})
    table = {n: {"tested": per[n]["n"], "top_region_correct": round(per[n]["top"] / per[n]["n"], 3), "mean_own_share": round(float(np.mean(share[n])), 3), "confused_with": dict(conf[n].most_common(3))} for n in names}
    group_means = {}
    for g, qs in by_group.items():
        keys = sorted({k for q in qs for k in q})
        group_means[g] = {k: round(float(np.mean([q.get(k, 0) for q in qs])), 3) for k in keys if np.mean([q.get(k, 0) for q in qs]) >= 0.05}
    p_all = aadr.freqs(genotypes, labels, names)
    people = {}
    for name, calls in chips.items():
        q, used = base.em(base.chip_vector(calls, sites), p_all)
        people[name] = {"shares": {k: round(float(v), 3) for k, v in sorted(zip(names, q), key=lambda x: -x[1]) if v >= 0.01}, "sites_used": used}
    total = sum(per[n]["n"] for n in names)
    result = {"mode": mode, "regions": len(names), "samples": int(len(labels)), "sites": len(sites), "test_seconds": round(seconds, 1), "unmapped_groups": unmapped, "overall_top_region_correct": round(sum(per[n]["top"] for n in names) / total, 3), "regions_table": table, "group_mean_shares": group_means, "people": people}
    out.write_text(json.dumps(result, indent=1))
    print(json.dumps({k: v for k, v in result.items() if k not in ("regions_table", "group_mean_shares")}, indent=1))
    for n, r in table.items():
        print(n, r)
    for g in ("Turkish", "Armenian", "Georgian", "Azeri", "Greek", "Bulgarian", "Hungarian", "Uzbek", "Kazakh", "Egyptian", "Lebanese_Muslim", "French", "English"):
        print(g, group_means.get(g))


if __name__ == "__main__":
    main()
