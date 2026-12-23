"""Compare settings on 20 other generated datasets, so they are not tuned to the published one."""
from generate import build
from run import FIRST_VERSION, database, export, ids, score, split_key

VERSIONS = {"First version, 7 days": FIRST_VERSION}
for days in (7, 14, 21, 28):
    VERSIONS[f"Compared with expected cash, {days} days"] = {"window_days": days}


def main(seeds=range(1, 21)):
    totals = {name: {"split_found": 0, "split_missed": 0, "split_false_alarms": 0,
                     "queue_found": 0, "queue_missed": 0, "queue_false_alarms": 0} for name in VERSIONS}
    for seed in seeds:
        customers, transactions, answers = build(seed)
        key = {a[0]: {"pattern": a[1], "needs_review": str(a[2])} for a in answers}
        for name, changes in VERSIONS.items():
            db = database(source=(customers, transactions), **changes)
            split = score(ids(db, "SELECT DISTINCT customer_id FROM split_alerts"), split_key(key))
            queue = score(ids(db, "SELECT customer_id FROM review_queue"), key)
            for part, result in (("split", split), ("queue", queue)):
                for field in ("found", "missed", "false_alarms"):
                    totals[name][f"{part}_{field}"] += result[field]
            db.close()
    rows = [{"version": name, "datasets": len(seeds), **values} for name, values in totals.items()]
    export("settings_test", rows)
    for r in rows:
        print(r)


if __name__ == "__main__":
    main()
