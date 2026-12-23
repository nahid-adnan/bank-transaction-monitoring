-- Transaction monitoring checks for fictional bank data. SQLite 3.25+.
-- Money is stored in whole cents. An alert is a reason to look. It is not proof of anything.

-- 1. Cash of $10,000 or more in one transaction. A report is due whether or not it looks suspicious.
CREATE VIEW cash_reports AS
SELECT txn_id, customer_id, txn_time, kind, amount_cents, branch
FROM transactions
WHERE kind IN ('cash_deposit', 'cash_withdrawal')
  AND amount_cents >= (SELECT cash_report_cents FROM settings);

-- 2. Split deposits. Each deposit is below the limit, but together they reach it within the window.
--    Each row looks back from one deposit, so a window can start on any day.
--    The last condition compares the cash with what the customer told the bank to expect.
CREATE VIEW split_alerts AS
SELECT d.customer_id, d.txn_id AS last_txn, date(d.txn_time) AS window_end,
       COUNT(*) AS deposits, COUNT(DISTINCT p.branch) AS branches,
       SUM(p.amount_cents) AS total_cents,
       c.expected_cash_monthly_cents * s.window_days / 30.0 AS expected_cents
FROM transactions d
JOIN settings s
JOIN customers c ON c.customer_id = d.customer_id
JOIN transactions p
  ON p.customer_id = d.customer_id AND p.kind = 'cash_deposit'
 AND p.amount_cents < s.cash_report_cents
 AND (p.txn_time < d.txn_time OR (p.txn_time = d.txn_time AND p.txn_id <= d.txn_id))
 AND julianday(date(d.txn_time)) - julianday(date(p.txn_time)) < s.window_days
WHERE d.kind = 'cash_deposit' AND d.amount_cents < s.cash_report_cents
GROUP BY d.txn_id
HAVING COUNT(*) >= s.min_deposits
   AND SUM(p.amount_cents) >= s.cash_report_cents
   AND SUM(p.amount_cents) > expected_cents * s.expected_cash_multiple;

-- 3. Money passed straight on. At least 90% of a large transfer leaves within 48 hours.
--    The transfer must also be large for this customer, not only large in dollars.
CREATE VIEW pass_through_alerts AS
SELECT i.customer_id, i.txn_id, i.txn_time, i.amount_cents,
       SUM(o.amount_cents) AS sent_cents,
       ROUND(100.0 * SUM(o.amount_cents) / i.amount_cents, 1) AS sent_pct
FROM transactions i
JOIN settings s
JOIN customers c ON c.customer_id = i.customer_id
JOIN transactions o
  ON o.customer_id = i.customer_id AND o.kind = 'transfer_out' AND o.txn_time >= i.txn_time
 AND strftime('%s', o.txn_time) - strftime('%s', i.txn_time) <= s.pass_hours * 3600
WHERE i.kind = 'transfer_in' AND i.amount_cents >= s.large_credit_cents
  AND i.amount_cents >= c.declared_monthly_cents * s.pass_income_multiple
GROUP BY i.txn_id
HAVING SUM(o.amount_cents) * 100 >= i.amount_cents * s.pass_pct;

-- 4. A quiet account wakes up. LAG() finds the gap since the previous transaction.
CREATE VIEW quiet_alerts AS
WITH gaps AS (
  SELECT *, julianday(date(txn_time)) - julianday(date(
           LAG(txn_time) OVER (PARTITION BY customer_id ORDER BY txn_time, txn_id))) AS quiet_days
  FROM transactions)
SELECT customer_id, txn_id, txn_time, amount_cents, CAST(quiet_days AS INTEGER) AS quiet_days
FROM gaps
WHERE quiet_days >= (SELECT quiet_days FROM settings)
  AND kind IN ('transfer_in', 'cash_deposit')
  AND amount_cents >= (SELECT large_credit_cents FROM settings);

-- 5. Income far above profile. One calendar month of credits against the income on file.
CREATE VIEW profile_alerts AS
SELECT t.customer_id, substr(t.txn_time, 1, 7) AS month,
       SUM(t.amount_cents) AS credit_cents, c.declared_monthly_cents,
       ROUND(1.0 * SUM(t.amount_cents) / c.declared_monthly_cents, 1) AS times_declared
FROM transactions t
JOIN customers c ON c.customer_id = t.customer_id
WHERE t.kind IN ('transfer_in', 'cash_deposit', 'salary', 'pension')
GROUP BY t.customer_id, month
HAVING SUM(t.amount_cents) > c.declared_monthly_cents * (SELECT profile_multiple FROM settings)
   AND SUM(t.amount_cents) >= (SELECT large_credit_cents FROM settings);

-- One row per customer and check, with the strongest example of each.
CREATE VIEW alerts AS
SELECT customer_id, 'Split cash deposits' AS check_name, 3 AS points, COUNT(*) AS hits,
       MAX(total_cents) AS largest_cents, MIN(window_end) AS first_seen
FROM split_alerts GROUP BY customer_id
UNION ALL
SELECT customer_id, 'Money passed straight on', 3, COUNT(*), MAX(amount_cents), MIN(date(txn_time))
FROM pass_through_alerts GROUP BY customer_id
UNION ALL
SELECT customer_id, 'Quiet account wakes up', 2, COUNT(*), MAX(amount_cents), MIN(date(txn_time))
FROM quiet_alerts GROUP BY customer_id
UNION ALL
SELECT customer_id, 'Income far above profile', 2, COUNT(*), MAX(credit_cents), MIN(month || '-01')
FROM profile_alerts GROUP BY customer_id;

-- The queue a reviewer would work through, highest points first.
CREATE VIEW review_queue AS
SELECT a.customer_id, c.segment, SUM(a.points) AS points, COUNT(*) AS checks,
       GROUP_CONCAT(a.check_name, ' + ') AS reasons,
       MAX(a.largest_cents) AS largest_cents, MIN(a.first_seen) AS first_seen
FROM (SELECT * FROM alerts ORDER BY points DESC, check_name) a
JOIN customers c ON c.customer_id = a.customer_id
GROUP BY a.customer_id;
