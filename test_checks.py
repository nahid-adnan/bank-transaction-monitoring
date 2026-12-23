"""Tests for the monitoring checks: edge cases on small examples, then the published data."""
import csv
import unittest

import generate
from run import FIRST_VERSION, ROOT, answer_key, comparisons, database, ids, score


class SmallCases(unittest.TestCase):
    """Each test starts with one customer who declared $5,000 a month and no regular cash."""

    def setUp(self):
        self.db = database(load=False)
        self.addCleanup(self.db.close)
        self.db.execute("INSERT INTO customers VALUES('X', 'Employee', 500000, 0)")
        self.n = 0

    def add(self, time, kind, dollars, customer="X"):
        self.n += 1
        self.db.execute("INSERT INTO transactions VALUES(?,?,?,?,?,'branch','North')",
                        (f"T{self.n:02d}", customer, time, kind, round(dollars * 100)))

    def count(self, view):
        return self.db.execute(f"SELECT COUNT(*) FROM {view}").fetchone()[0]

    def test_cash_report_starts_at_exactly_10000(self):
        self.add("2026-01-05 10:00", "cash_deposit", 9999.99)
        self.assertEqual(self.count("cash_reports"), 0)
        self.add("2026-03-05 10:00", "cash_withdrawal", 10000)
        self.assertEqual(self.count("cash_reports"), 1)

    def test_transfers_never_need_a_cash_report(self):
        self.add("2026-01-05 10:00", "transfer_in", 50000)
        self.assertEqual(self.count("cash_reports"), 0)

    def test_split_deposits_reach_the_limit_together(self):
        for day, amount in ((5, 3000), (6, 3000), (7, 3999.99)):
            self.add(f"2026-01-{day:02d} 10:00", "cash_deposit", amount)
        self.assertEqual(self.count("split_alerts"), 0)
        self.add("2026-01-08 10:00", "cash_deposit", 0.01)
        self.assertEqual(self.count("split_alerts"), 1)

    def test_two_deposits_are_not_enough(self):
        self.add("2026-01-05 10:00", "cash_deposit", 9000)
        self.add("2026-01-06 10:00", "cash_deposit", 9000)
        self.assertEqual(self.count("split_alerts"), 0)

    def test_window_is_21_days_including_the_last(self):
        self.add("2026-01-01 10:00", "cash_deposit", 4000)
        self.add("2026-01-10 10:00", "cash_deposit", 4000)
        self.add("2026-01-22 09:00", "cash_deposit", 4000)
        self.assertEqual(self.count("split_alerts"), 0)
        self.db.execute("UPDATE transactions SET txn_time='2026-01-21 23:00' WHERE txn_id='T03'")
        self.assertEqual(self.count("split_alerts"), 1)

    def test_expected_cash_explains_a_busy_shop(self):
        self.db.execute("INSERT INTO customers VALUES('SHOP', 'Cash business', 8000000, 4000000)")
        for day in (5, 7, 9, 12):
            self.add(f"2026-01-{day:02d} 10:00", "cash_deposit", 4000, "SHOP")
            self.add(f"2026-01-{day:02d} 10:00", "cash_deposit", 4000, "X")
        self.assertEqual(ids(self.db, "SELECT DISTINCT customer_id FROM split_alerts"), ["X"])

    def test_pass_through_needs_90_percent_within_48_hours(self):
        self.add("2026-02-02 09:00", "transfer_in", 10000)
        self.add("2026-02-03 09:00", "transfer_out", 8999.99)
        self.add("2026-02-04 09:01", "transfer_out", 1000)
        self.assertEqual(self.count("pass_through_alerts"), 0)
        self.add("2026-02-04 09:00", "transfer_out", 0.01)
        self.assertEqual(self.count("pass_through_alerts"), 1)

    def test_money_sent_before_it_arrives_does_not_count(self):
        self.add("2026-02-02 08:59", "transfer_out", 9900)
        self.add("2026-02-02 09:00", "transfer_in", 10000)
        self.assertEqual(self.count("pass_through_alerts"), 0)

    def test_quiet_account_boundary(self):
        self.add("2026-01-01 10:00", "card_purchase", 20)
        self.add("2026-03-31 10:00", "transfer_in", 5000)   # 89 days
        self.assertEqual(self.count("quiet_alerts"), 0)
        self.db.execute("UPDATE transactions SET txn_time='2026-04-01 10:00' WHERE txn_id='T02'")
        self.assertEqual(self.count("quiet_alerts"), 1)

    def test_profile_must_be_above_three_times_declared(self):
        self.add("2026-05-01 10:00", "transfer_in", 15000)
        self.assertEqual(self.count("profile_alerts"), 0)
        self.add("2026-05-31 23:59", "salary", 0.01)
        self.assertEqual(self.count("profile_alerts"), 1)


class PublishedData(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db, cls.key = database(), answer_key()

    @classmethod
    def tearDownClass(cls):
        cls.db.close()

    def test_queue_result(self):
        queue = ids(self.db, "SELECT customer_id FROM review_queue")
        self.assertEqual(len(queue), len(set(queue)))
        self.assertEqual(score(queue, self.key), {"flagged": 34, "found": 24, "missed": 0, "false_alarms": 10})

    def test_cash_rule_alone_finds_no_split_deposits(self):
        first = comparisons()[0]
        self.assertEqual((first["found"], first["missed"]), (0, 10))

    def test_first_version_flags_twelve_busy_shops(self):
        db = database(**FIRST_VERSION)
        self.addCleanup(db.close)
        flagged = {self.key[c]["pattern"] for c in ids(db, "SELECT DISTINCT customer_id FROM split_alerts")
                   if self.key[c]["needs_review"] == "0"}
        self.assertEqual(flagged, {"Busy cash business"})

    def test_generator_rebuilds_the_published_files(self):
        for name, rows in zip(("customers", "transactions", "answer_key"), generate.build()):
            with (ROOT / "data" / f"{name}.csv").open(encoding="utf-8", newline="") as f:
                saved = list(csv.reader(f))[1:]
            self.assertEqual(saved, [[str(v) for v in row] for row in rows])

    def test_checks_never_read_the_answer_key(self):
        self.assertNotIn("answer", (ROOT / "analysis.sql").read_text(encoding="utf-8").lower())


if __name__ == "__main__":
    unittest.main()
