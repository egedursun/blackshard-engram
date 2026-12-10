import sqlite3
from pathlib import Path


def write(path, genome):
    path = Path(path)
    tmp = path.with_suffix(".tmp")
    tmp.unlink(missing_ok=True)
    db = sqlite3.connect(tmp)
    db.execute("PRAGMA journal_mode = OFF")
    db.execute("PRAGMA synchronous = OFF")
    db.execute("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)")
    db.execute("CREATE TABLE genotypes (chrom TEXT NOT NULL, pos INTEGER NOT NULL, genotype TEXT NOT NULL)")
    db.execute("CREATE TABLE rsids (rsid TEXT PRIMARY KEY, chrom TEXT NOT NULL, pos INTEGER NOT NULL)")
    db.execute("CREATE TABLE nocalls (chrom TEXT NOT NULL, pos INTEGER NOT NULL)")
    db.execute("CREATE TABLE unknown (chrom TEXT NOT NULL, start INTEGER NOT NULL, finish INTEGER NOT NULL)")
    db.executemany("INSERT INTO meta VALUES (?, ?)", [("kind", genome.kind), ("build", str(genome.build)), ("sex", genome.sex or ""), ("absent_is_reference", "1" if genome.absent_is_reference else "0"), ("coordinates", "GRCh37")])
    db.executemany("INSERT INTO genotypes VALUES (?, ?, ?)", ((c, p, g) for (c, p), g in genome.calls.items()))
    db.executemany("INSERT OR IGNORE INTO rsids VALUES (?, ?, ?)", ((r, c, p) for r, (c, p) in genome.rsids.items() if r.startswith("rs")))
    db.executemany("INSERT INTO nocalls VALUES (?, ?)", genome.nocalls)
    db.executemany("INSERT INTO unknown VALUES (?, ?, ?)", ((c, a, b) for c, (starts, ends) in genome.unknown.items() for a, b in zip(starts, ends)))
    db.execute("CREATE INDEX genotypes_at ON genotypes (chrom, pos)")
    db.execute("CREATE INDEX nocalls_at ON nocalls (chrom, pos)")
    db.execute("CREATE INDEX unknown_at ON unknown (chrom, start)")
    db.commit()
    db.close()
    tmp.replace(path)
