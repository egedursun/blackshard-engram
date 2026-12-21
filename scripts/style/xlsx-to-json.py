import argparse
import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCHEMA = ROOT / "src-tauri" / "style" / "schema.json"
LOCALES = {lang: ROOT / "src-tauri" / "locales" / lang / "ai.json" for lang in ("tr", "en")}
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
TYPES = {"Var/Yok": "binary", "Tek seçim": "single", "Çoklu seçim": "multi", "Yes/No": "binary", "Single choice": "single", "Multiple choice": "multi"}
NONE = {"—", "-", ""}


def fail(message):
    print(f"error: {message}", file=sys.stderr)
    sys.exit(1)


def read_xlsx(path):
    with zipfile.ZipFile(path) as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            for si in ET.fromstring(z.read("xl/sharedStrings.xml")).iter(f"{NS}si"):
                shared.append("".join(t.text or "" for t in si.iter(f"{NS}t")))
        rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
        sheets = {}
        for sheet in ET.fromstring(z.read("xl/workbook.xml")).find(f"{NS}sheets"):
            target = rels[sheet.get(f"{REL}id")].lstrip("/")
            target = target if target.startswith("xl/") else f"xl/{target}"
            rows = []
            for row in ET.fromstring(z.read(target)).iter(f"{NS}row"):
                cells = {}
                for c in row.findall(f"{NS}c"):
                    column = re.match(r"[A-Z]+", c.get("r")).group()
                    kind = c.get("t")
                    value = c.find(f"{NS}v")
                    inline = c.find(f"{NS}is")
                    if inline is not None:
                        text = "".join(t.text or "" for t in inline.iter(f"{NS}t"))
                    elif value is None:
                        text = ""
                    elif kind == "s":
                        text = shared[int(value.text)]
                    else:
                        text = value.text or ""
                    cells[column] = text.strip()
                if any(cells.values()):
                    rows.append(cells)
            sheets[sheet.get("name")] = rows
    return sheets


def sheet(book, *names):
    for name in names:
        if name in book:
            return book[name]
    fail(f"none of the sheets {names} found; sheets are {list(book)}")


def lines(text):
    return [part.strip() for part in text.split("\n") if part.strip()]


def parse_schema(book):
    rules_rows = sheet(book, "Kurallar", "Rules")
    title = rules_rows[0].get("A", "")
    rules = [r["A"] for r in rules_rows[1:] if r.get("A")]
    rows = sheet(book, "Şema", "Schema")
    header = rows[0]
    if header.get("A") not in ("ID",):
        fail(f"unexpected schema header {header}")
    questions = []
    for row in rows[1:]:
        qid = row.get("A", "")
        if not qid:
            continue
        names = lines(row.get("C", ""))
        ids = lines(row.get("D", ""))
        closes = [c for c in row.get("G", "").split("\n")]
        if len(names) != len(ids):
            fail(f"{qid}: {len(names)} option names but {len(ids)} option ids")
        while len(closes) < len(ids):
            closes.append("—")
        kind = TYPES.get(row.get("F", ""))
        if kind is None:
            fail(f"{qid}: unknown type {row.get('F')!r}")
        options = []
        none_seen = False
        for name, oid, close in zip(names, ids, closes):
            if not oid.startswith(qid + "."):
                fail(f"{qid}: option id {oid} does not belong to the question")
            targets = [] if close.strip() in NONE else [t.strip() for t in close.split(",") if t.strip() not in NONE]
            if oid.endswith(".0"):
                none_seen = True
                if targets:
                    fail(f"{oid}: Yok closes nothing")
                continue
            options.append({"id": oid, "name": name, "closes": targets})
        if not none_seen:
            fail(f"{qid}: no Yok option (.0)")
        if not options:
            fail(f"{qid}: no options")
        if kind == "binary" and len(options) != 1:
            fail(f"{qid}: a Var/Yok question has exactly one option besides Yok")
        questions.append({"id": qid, "type": kind, "name": row.get("B", ""), "examples": row.get("E", ""), "options": options})
    return title, rules, questions


def parse_blocks(book):
    rows = sheet(book, "Blok cümleleri", "Block sentences")
    out = {}
    for row in rows[1:]:
        oid, sentence = row.get("A", ""), row.get("D", "")
        if not oid:
            continue
        if not sentence:
            fail(f"{oid}: empty block sentence")
        if oid in out:
            fail(f"{oid}: two block sentences")
        out[oid] = sentence
    return out


def check(questions, blocks, retired):
    qids = [q["id"] for q in questions]
    if len(set(qids)) != len(qids):
        fail("a question id is used twice")
    options = {o["id"]: q for q in questions for o in q["options"]}
    if len(options) != sum(len(q["options"]) for q in questions):
        fail("an option id is used twice")
    for q in questions:
        for o in q["options"]:
            for target in o["closes"]:
                if target not in options:
                    fail(f"{o['id']} closes unknown {target}")
                back = next(x for x in options[target]["options"] if x["id"] == target)
                if o["id"] not in back["closes"]:
                    fail(f"{o['id']} closes {target} but not the other way round")
    reused = sorted((set(qids) & set(retired["questions"])) | (set(options) & set(retired["options"])))
    if reused:
        fail(f"retired ids are used again: {', '.join(reused)}")
    missing = sorted(set(options) - set(blocks))
    extra = sorted(set(blocks) - set(options))
    if missing or extra:
        fail(f"block sentences missing for {missing}, unknown in block file {extra}")


def localized(tr, en):
    return {"tr": tr, "en": en if en else tr}


def fingerprint(doc):
    def strip(value):
        if isinstance(value, dict):
            if set(value) == {"tr", "en"}:
                return value["tr"]
            return {k: strip(v) for k, v in value.items() if k != "version"}
        if isinstance(value, list):
            return [strip(v) for v in value]
        return value

    return hashlib.sha256(json.dumps(strip(doc), ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description="Convert the owner's style schema and block sentence workbooks into src-tauri/style/schema.json and the ai.style.option dictionary entries.")
    parser.add_argument("schema", help="Turkish schema workbook (Kim Jurgens sema.xlsx)")
    parser.add_argument("blocks", help="Turkish block sentence workbook (Uslup blok cumleleri.xlsx)")
    parser.add_argument("--en-schema", help="English schema workbook with the same ids")
    parser.add_argument("--en-blocks", help="English block sentence workbook with the same ids")
    parser.add_argument("--check", action="store_true", help="only report whether the repository files are up to date")
    args = parser.parse_args()

    title, rules, questions = parse_schema(read_xlsx(args.schema))
    blocks = parse_blocks(read_xlsx(args.blocks))
    en_title, en_rules, en_questions = parse_schema(read_xlsx(args.en_schema)) if args.en_schema else (None, None, None)
    en_blocks = parse_blocks(read_xlsx(args.en_blocks)) if args.en_blocks else None

    old = json.loads(SCHEMA.read_text(encoding="utf-8")) if SCHEMA.exists() else {"version": 0, "retired": {"questions": [], "options": []}, "questions": []}
    old_q = {q["id"]: q for q in old.get("questions", [])}
    old_o = {o["id"]: o for q in old.get("questions", []) for o in q["options"]}
    retired = {"questions": list(old["retired"]["questions"]), "options": list(old["retired"]["options"])}
    check(questions, blocks, retired)
    new_q = {q["id"] for q in questions}
    new_o = {o["id"] for q in questions for o in q["options"]}
    retired["questions"] = sorted(set(retired["questions"]) | (set(old_q) - new_q))
    retired["options"] = sorted(set(retired["options"]) | (set(old_o) - new_o))

    en_q = {q["id"]: q for q in en_questions or []}
    en_o = {o["id"]: o for q in en_questions or [] for o in q["options"]}

    def keep(old_value, tr):
        if isinstance(old_value, dict) and old_value.get("tr") == tr:
            return old_value.get("en")
        return None

    old_rules = old.get("rules", [])
    doc_rules = []
    for i, rule in enumerate(rules):
        given = en_rules[i] if en_rules and i < len(en_rules) else None
        doc_rules.append(localized(rule, given or keep(old_rules[i] if i < len(old_rules) else None, rule)))
    doc_questions = []
    for q in questions:
        before = old_q.get(q["id"], {})
        theirs = en_q.get(q["id"], {})
        doc_questions.append(
            {
                "id": q["id"],
                "type": q["type"],
                "name": localized(q["name"], theirs.get("name") or keep(before.get("name"), q["name"])),
                "examples": localized(q["examples"], theirs.get("examples") or keep(before.get("examples"), q["examples"])),
                "options": [
                    {"id": o["id"], "name": localized(o["name"], en_o.get(o["id"], {}).get("name") or keep(old_o.get(o["id"], {}).get("name"), o["name"])), "closes": o["closes"]}
                    for o in q["options"]
                ],
            }
        )
    doc = {
        "version": old.get("version", 0),
        "title": localized(title, en_title or keep(old.get("title"), title)),
        "rules": doc_rules,
        "retired": retired,
        "questions": doc_questions,
    }
    if fingerprint(doc) != fingerprint(old):
        doc["version"] = old.get("version", 0) + 1

    dictionaries = {lang: json.loads(path.read_text(encoding="utf-8")) for lang, path in LOCALES.items()}
    old_en = dictionaries["en"].get("style", {}).get("option", {})
    old_tr = dictionaries["tr"].get("style", {}).get("option", {})
    sentences = {"tr": dict(blocks), "en": {}}
    for oid, sentence in blocks.items():
        if en_blocks and oid in en_blocks:
            sentences["en"][oid] = en_blocks[oid]
        elif oid in old_en and old_tr.get(oid) == sentence:
            sentences["en"][oid] = old_en[oid]
        else:
            sentences["en"][oid] = sentence

    outputs = {SCHEMA: json.dumps(doc, ensure_ascii=False, indent=1) + "\n"}
    for lang, path in LOCALES.items():
        data = dictionaries[lang]
        data.setdefault("style", {})["option"] = {oid: sentences[lang][oid] for oid in sorted(sentences[lang])}
        outputs[path] = json.dumps(data, ensure_ascii=False, indent=2) + "\n"

    stale = [path for path, text in outputs.items() if not path.exists() or path.read_text(encoding="utf-8") != text]
    if args.check:
        for path in stale:
            print(f"out of date: {path.relative_to(ROOT)}")
        sys.exit(1 if stale else 0)
    for path in stale:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(outputs[path], encoding="utf-8")
        print(f"wrote {path.relative_to(ROOT)}")
    untranslated = sum(1 for q in doc_questions if q["name"]["tr"] == q["name"]["en"]) + sum(1 for oid in sentences["en"] if sentences["en"][oid] == blocks[oid])
    counts = {kind: sum(1 for q in questions if q["type"] == kind) for kind in ("binary", "multi", "single")}
    print(f"schema version {doc['version']}: {len(questions)} questions ({counts['binary']} Var/Yok, {counts['multi']} çoklu, {counts['single']} tek), {len(new_o)} options, {len(rules)} rules; retired {len(retired['questions'])} questions and {len(retired['options'])} options; {untranslated} English texts still equal the Turkish")


if __name__ == "__main__":
    main()
