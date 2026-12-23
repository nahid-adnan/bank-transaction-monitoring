"""Run the monitoring checks using only Python's standard library. Run from any directory."""
import csv
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "results"

SETTINGS = {
    "cash_report_cents": 1_000_000,     # A$10,000 in one cash transaction
    "window_days": 21,                  # days covered by the split-deposit check
    "min_deposits": 3,
    "expected_cash_multiple": 1.5,      # cash above 1.5 times what the customer said to expect
    "large_credit_cents": 500_000,      # A$5,000
    "pass_hours": 48,
    "pass_pct": 90,
    "pass_income_multiple": 0.5,        # the transfer is at least half a month of declared income
    "quiet_days": 90,
    "profile_multiple": 3,
}
SCHEMA = """
CREATE TABLE customers(
  customer_id TEXT PRIMARY KEY, segment TEXT NOT NULL,
  declared_monthly_cents INTEGER NOT NULL CHECK(declared_monthly_cents > 0),
  expected_cash_monthly_cents INTEGER NOT NULL CHECK(expected_cash_monthly_cents >= 0));
CREATE TABLE transactions(
  txn_id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(customer_id),
  txn_time TEXT NOT NULL CHECK(datetime(txn_time) IS NOT NULL),
  kind TEXT NOT NULL CHECK(kind IN ('salary','pension','transfer_in','transfer_out',
    'card_purchase','cash_deposit','cash_withdrawal')),
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  channel TEXT NOT NULL, branch TEXT NOT NULL);
CREATE INDEX by_customer ON transactions(customer_id, kind, txn_time);
"""


FIRST_VERSION = {"window_days": 7, "expected_cash_multiple": 0, "pass_income_multiple": 0}


def database(load=True, source=None, **changes):
    """Build the database in memory. Keyword arguments override a setting."""
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    db.executescript(SCHEMA)
    values = {**SETTINGS, **changes}
    if set(values) != set(SETTINGS):
        raise ValueError("Unknown setting")
    db.execute(f"CREATE TABLE settings({', '.join(values)})")
    db.execute(f"INSERT INTO settings VALUES({', '.join('?' * len(values))})", list(values.values()))
    if source:
        db.executemany("INSERT INTO customers VALUES(?,?,?,?)", source[0])
        db.executemany("INSERT INTO transactions VALUES(?,?,?,?,?,?,?)", source[1])
    elif load:
        for table in ("customers", "transactions"):
            with (ROOT / "data" / f"{table}.csv").open(encoding="utf-8", newline="") as f:
                rows = csv.reader(f)
                if next(rows) != [c[1] for c in db.execute(f"PRAGMA table_info({table})")]:
                    raise ValueError(f"Column mismatch in {table}")
                rows = list(rows)
                db.executemany(f"INSERT INTO {table} VALUES({', '.join('?' * len(rows[0]))})", rows)
    db.executescript((ROOT / "analysis.sql").read_text(encoding="utf-8"))
    return db


def fetch(db, sql, *args):
    return [dict(r) for r in db.execute(sql, args)]


def answer_key():
    with (ROOT / "data" / "answer_key.csv").open(encoding="utf-8", newline="") as f:
        return {r["customer_id"]: r for r in csv.DictReader(f)}


def score(flagged, key):
    """Compare flagged customers with the answer key. The checks never read this file."""
    real = {c for c, r in key.items() if r["needs_review"] == "1"}
    flagged = set(flagged)
    return {"flagged": len(flagged), "found": len(flagged & real), "missed": len(real - flagged),
            "false_alarms": len(flagged - real)}


def ids(db, sql):
    return [r[0] for r in db.execute(sql)]


def split_key(key):
    """The part of the answer key that tests the split-deposit check on its own."""
    return {c: r for c, r in key.items() if "plit" in r["pattern"] or r["needs_review"] == "0"}


def comparisons():
    """The split-deposit check and the full queue, before and after comparing with the customer's own profile."""
    key, first, final = answer_key(), database(**FIRST_VERSION), database()
    split, queue = "SELECT DISTINCT customer_id FROM split_alerts", "SELECT customer_id FROM review_queue"
    return [
        {"check": "Single cash amounts of $10,000 or more",
         **score(ids(first, "SELECT DISTINCT customer_id FROM cash_reports"), split_key(key))},
        {"check": "Split deposits, first version", **score(ids(first, split), split_key(key))},
        {"check": "Split deposits, compared with expected cash", **score(ids(final, split), split_key(key))},
        {"check": "Whole review queue, first version", **score(ids(first, queue), key)},
        {"check": "Whole review queue, final version", **score(ids(final, queue), key)},
    ]


def export(name, rows):
    """Write a CSV. Columns ending in _cents become dollars."""
    with (OUT / f"{name}.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow([k.replace("_cents", "_aud") for k in rows[0]])
        for r in rows:
            w.writerow([f"{v // 100}.{v % 100:02d}" if k.endswith("_cents") else v for k, v in r.items()])


def run():
    db, key = database(), answer_key()
    OUT.mkdir(exist_ok=True)
    queue = fetch(db, "SELECT * FROM review_queue ORDER BY points DESC, largest_cents DESC, customer_id")
    alerts = fetch(db, "SELECT * FROM alerts ORDER BY customer_id, points DESC, check_name")
    reports = fetch(db, "SELECT * FROM cash_reports ORDER BY txn_time, txn_id")
    versions = comparisons()
    export("review_queue", queue)
    export("alerts", alerts)
    export("cash_reports", reports)
    export("version_comparison", versions)
    result = score([q["customer_id"] for q in queue], key)
    print(db.execute("SELECT COUNT(*) FROM customers").fetchone()[0], "customers,",
          db.execute("SELECT COUNT(*) FROM transactions").fetchone()[0], "transactions")
    print(len(reports), "cash reports from", len({r["customer_id"] for r in reports}), "customers")
    print("Review queue:", result)
    for v in versions:
        print(" ", v)
    return db, queue, alerts, reports, versions, result, key


if __name__ == "__main__":
    data = run()
    try:
        from report import render
    except ImportError:
        render = None
    if render:
        render(OUT, *data)
