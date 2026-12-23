"""Create the fictional customers and transactions. A fixed seed gives the same files every time."""
import csv
import random
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent
START = datetime(2026, 1, 1)
DAYS = 181  # 1 January to 30 June 2026
BRANCHES = ["North", "Central", "Harbour", "Hills"]


def build(seed=2026):
    """Return customers, transactions and the answer key for one seed."""
    R = random.Random(seed)
    customers, transactions, answers = [], [], []


    def dollars(low, high, step=5):
        """A random whole-dollar amount in cents."""
        return R.randrange(low, high + 1, step) * 100


    def at(day, hour=None, minute=None):
        return START + timedelta(days=day, hours=R.randint(9, 16) if hour is None else hour,
                                 minutes=R.randint(0, 59) if minute is None else minute)


    def add(cid, when, kind, cents, channel="online", branch=""):
        if when < START + timedelta(days=DAYS):
            transactions.append([cid, when, kind, cents, channel, branch])


    def cash(cid, when, cents, branch=None):
        add(cid, when, "cash_deposit", cents, "branch", branch or R.choice(BRANCHES))


    def customer(segment, monthly, expected_cash=0):
        cid = f"C{len(customers) + 1:03d}"
        customers.append([cid, segment, monthly * 100, expected_cash * 100])
        return cid


    def everyday(cid, segment, monthly, first=0, last=DAYS):
        """Ordinary activity: pay, rent, card spending and small cash."""
        if segment == "Employee":
            for d in range(R.randint(0, 13), DAYS, 14):
                if first <= d < last:
                    add(cid, at(d, 6), "salary", round(monthly * 12 / 26) * 100)
        elif segment == "Retiree":
            for d in range(R.randint(0, 13), DAYS, 14):
                if first <= d < last:
                    add(cid, at(d, 6), "pension", round(monthly * 12 / 26) * 100)
        elif segment == "Student":
            for d in range(R.randint(0, 27), DAYS, 30):
                if first <= d < last:
                    add(cid, at(d), "transfer_in", round(monthly * R.uniform(.8, 1.05)) * 100)
        elif segment == "Sole trader":
            for d in range(R.randint(0, 9), DAYS, 10):
                if first <= d < last:
                    add(cid, at(d), "transfer_in", round(monthly / 3 * R.uniform(.6, 1.2)) * 100)
        for month in range(6):
            d = month * 30 + R.randint(0, 6)
            if first <= d < last:
                add(cid, at(d), "transfer_out", round(monthly * R.uniform(.25, .38)) * 100)
            for _ in range(R.randint(3, 6)):
                d = month * 30 + R.randint(0, 29)
                if first <= d < last:
                    add(cid, at(d), "card_purchase", R.randint(900, 21000), "card")
            if R.random() < .5:
                d = month * 30 + R.randint(0, 29)
                if first <= d < last:
                    add(cid, at(d), "cash_withdrawal", dollars(40, 400, 20), "atm")
            if R.random() < .12:
                d = month * 30 + R.randint(0, 29)
                if first <= d < last:
                    cash(cid, at(d), dollars(100, 900, 50))


    def answer(cid, pattern, truth, note):
        answers.append([cid, pattern, truth, note])


    INCOME = {"Employee": (4200, 8600), "Retiree": (2100, 3300), "Student": (1300, 2300), "Sole trader": (5200, 9800)}


    def person(segment, first=0, last=DAYS):
        monthly = R.randrange(*INCOME[segment], 50)
        cid = customer(segment, monthly)
        everyday(cid, segment, monthly, first, last)
        return cid, monthly


    def shop(low, high, visits):
        """A cash business that banks its takings two or three times a week."""
        takings = R.randrange(low, high, 500)
        expected_cash = round(takings * R.uniform(.5, .62) / 100) * 100
        cid = customer("Cash business", takings, expected_cash)
        per_visit = expected_cash / (visits * 30 / 7)
        for week in range(DAYS // 7 + 1):
            for d in R.sample(range(7), visits):
                if week * 7 + d < DAYS:
                    cash(cid, at(week * 7 + d), round(per_visit * R.uniform(.8, 1.2) / 5) * 500, "Central")
            add(cid, at(week * 7 + 2), "transfer_in", round((takings - expected_cash) * 7 / 30 * R.uniform(.85, 1.1)) * 100)
            add(cid, at(week * 7 + 4), "transfer_out", round(takings * 7 / 30 * R.uniform(.55, .75)) * 100)
        return cid


    # Ordinary customers
    for segment, count in [("Employee", 192), ("Student", 56), ("Retiree", 54), ("Sole trader", 34)]:
        for _ in range(count):
            person(segment)
    for _ in range(16):
        shop(14000, 26000, 2)

    # Honest customers who can look unusual
    for _ in range(12):
        answer(shop(74000, 98000, 3), "Busy cash business", 0, "Regular takings, in line with the declared business")
    for amount in (52000, 68500, 81000):
        cid, _ = person("Employee")
        when = at(R.randint(40, 140), 10)
        add(cid, when, "transfer_in", amount * 100)
        add(cid, when + timedelta(hours=R.randint(20, 40)), "transfer_out", round(amount * .98) * 100)
        answer(cid, "House deposit", 0, "Family gift paid on to a conveyancer")
    for amount in (11500, 14200, 10000):
        cid, _ = person("Employee")
        cash(cid, at(R.randint(30, 150)), amount * 100)
        answer(cid, "Sold a car for cash", 0, "One large deposit. A cash report is due, with no other concern")
    for months in (4, 5, 6, 5):
        cid, monthly = person("Employee")
        add(cid, at(R.randint(30, 150)), "transfer_in", monthly * months * 100)
        answer(cid, "Redundancy or insurance payout", 0, "One large payment from a known organisation")
    for amount in (7200, 9600):
        cid, _ = person("Employee", 0, 4)
        cash(cid, at(1), 15000, "Hills")
        d = R.randint(104, 135)
        add(cid, at(d), "transfer_in", amount * 100)
        for k in range(5):
            add(cid, at(d + 3 + k * 6), "card_purchase", R.randint(2500, 18000), "card")
        answer(cid, "Back from overseas", 0, "Own savings moved back after time away")

    # Patterns that deserve a closer look
    for n in range(8):
        segment = ["Employee", "Student", "Sole trader", "Employee", "Student", "Employee", "Sole trader", "Retiree"][n]
        cid, _ = person(segment)
        for burst in range(R.choice([1, 2])):
            d = R.randint(15, 70) + burst * 80
            for k in range(R.randint(3, 5)):
                cash(cid, at(d + k + (k > 2)), dollars(7100, 9800, 50), BRANCHES[(n + k) % 4])
        answer(cid, "Split cash deposits", 1, "Several deposits under $10,000 at different branches within a week")
    for n in range(2):
        cid, _ = person("Sole trader")
        d = R.randint(20, 50)
        for k in range(5):
            cash(cid, at(d + k * 5), dollars(6200, 8900, 50), BRANCHES[k % 4])
        answer(cid, "Slow split deposits", 1, "Deposits under $10,000 spread five days apart")
    for n in range(6):
        cid, _ = person(["Student", "Student", "Employee", "Student", "Employee", "Retiree"][n])
        for k in range(R.randint(2, 3)):
            when, amount = at(R.randint(10, 50) + k * 45, 9), R.randrange(8000, 23000, 100)
            add(cid, when, "transfer_in", amount * 100)
            first = round(amount * R.uniform(.45, .6))
            add(cid, when + timedelta(hours=R.randint(2, 8)), "transfer_out", first * 100)
            add(cid, when + timedelta(hours=R.randint(12, 30)), "transfer_out", (round(amount * R.uniform(.94, .99)) - first) * 100)
        answer(cid, "Money passed straight on", 1, "Large transfers in, almost all sent out within two days")
    for n in range(4):
        cid, _ = person("Retiree" if n % 2 else "Employee", 0, 5)
        add(cid, at(2), "card_purchase", 3450, "card")
        d = R.randint(98, 140)
        amount = R.randrange(12000, 29000, 100)
        add(cid, at(d), "transfer_in", amount * 100)
        for k in range(4):
            add(cid, at(d + 3 + k * 3), "cash_withdrawal", dollars(900, 1900, 50), "branch", R.choice(BRANCHES))
        answer(cid, "Quiet account wakes up", 1, "No activity for over 90 days, then a large credit and repeated cash withdrawals")
    for n in range(4):
        cid, monthly = person("Student")
        d = R.choice([31, 59, 90, 120])
        for k in range(R.randint(8, 11)):
            add(cid, at(d + R.randint(0, 26)), "transfer_in", R.randrange(900, 2400, 10) * 100)
        answer(cid, "Income far above profile", 1, "Many payments in one month, far above the income on file")

    # Shuffle IDs so that position in the file gives nothing away
    order = list(range(1, len(customers) + 1))
    R.shuffle(order)
    new = {c[0]: f"C{order[i]:03d}" for i, c in enumerate(customers)}
    customers = sorted([new[c[0]], *c[1:]] for c in customers)
    answers = sorted([new[a[0]], *a[1:]] for a in answers)
    transactions = sorted(([new[t[0]], *t[1:]] for t in transactions), key=lambda t: (t[1], t[0], t[2], t[3]))
    transactions = [[f"T{i:05d}", t[0], t[1].strftime("%Y-%m-%d %H:%M"), *t[2:]] for i, t in enumerate(transactions, 1)]
    return customers, transactions, answers


def write(name, header, rows):
    with (ROOT / "data" / name).open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(header)
        w.writerows(rows)


if __name__ == "__main__":
    customers, transactions, answers = build()
    write("customers.csv", ["customer_id", "segment", "declared_monthly_cents", "expected_cash_monthly_cents"], customers)
    write("transactions.csv", ["txn_id", "customer_id", "txn_time", "kind", "amount_cents", "channel", "branch"],
          transactions)
    write("answer_key.csv", ["customer_id", "pattern", "needs_review", "story"], answers)
    print(len(customers), "customers,", len(transactions), "transactions,", len(answers), "answer-key rows")
