"""Build the README chart and the offline dashboard from the query results."""
import csv
import json
from datetime import date
from html import escape

from run import FIRST_VERSION, ROOT, SETTINGS, database, fetch

EXAMPLE = "C020"


def money(cents):
    return f"${cents / 100:,.0f}"


def day(text):
    d = date.fromisoformat(text[:10])
    return f"{d.day} {d:%b}"


def evidence(db, cid):
    """The transactions behind each alert and a plain-English note about the strongest example."""
    notes, flagged = [], set()
    split = fetch(db, "SELECT * FROM split_alerts WHERE customer_id=? ORDER BY total_cents DESC, window_end LIMIT 1", cid)
    if split:
        s = split[0]
        rows = fetch(db, """SELECT txn_id, txn_time FROM transactions WHERE customer_id=? AND kind='cash_deposit'
          AND amount_cents<? AND date(txn_time)<=? AND julianday(?)-julianday(date(txn_time))<? ORDER BY txn_time""",
                     cid, SETTINGS["cash_report_cents"], s["window_end"], s["window_end"], SETTINGS["window_days"])
        flagged |= {r["txn_id"] for r in rows}
        notes.append({"check": "Split cash deposits",
                      "seen": f"{s['deposits']} cash deposits under $10,000 at {s['branches']} branches, {day(rows[0]['txn_time'])} to {day(rows[-1]['txn_time'])}. "
                              f"Together they come to {money(s['total_cents'])}. The customer told the bank to expect "
                              f"{money(s['expected_cents']) + ' in cash over this time' if s['expected_cents'] else 'no regular cash'}.",
                      "innocent": "Selling belongings, or a small business that has not updated its details.",
                      "next": "Ask where the cash came from and look for receipts. Check that nobody is telling the customer what to do."})
    through = fetch(db, "SELECT * FROM pass_through_alerts WHERE customer_id=? ORDER BY amount_cents DESC", cid)
    if through:
        for t in through:
            flagged.add(t["txn_id"])
            flagged |= {r["txn_id"] for r in fetch(db, """SELECT txn_id FROM transactions WHERE customer_id=? AND kind='transfer_out'
              AND txn_time>=? AND strftime('%s',txn_time)-strftime('%s',?)<=?""", cid, t["txn_time"], t["txn_time"], SETTINGS["pass_hours"] * 3600)}
        t = through[0]
        times = "once" if len(through) == 1 else f"{len(through)} times"
        notes.append({"check": "Money passed straight on",
                      "seen": f"Seen {times}. The largest was {money(t['amount_cents'])} on {day(t['txn_time'])}, and {t['sent_pct']:g}% of it left within 48 hours.",
                      "innocent": "A house deposit paid to a conveyancer looks exactly like this.",
                      "next": "Ask for the contract or invoice. Check who sent the money and who received it."})
    quiet = fetch(db, "SELECT * FROM quiet_alerts WHERE customer_id=? ORDER BY amount_cents DESC LIMIT 1", cid)
    if quiet:
        q = quiet[0]
        flagged.add(q["txn_id"])
        notes.append({"check": "Quiet account wakes up",
                      "seen": f"No activity for {q['quiet_days']} days, then {money(q['amount_cents'])} arrived on {day(q['txn_time'])}.",
                      "innocent": "Someone back from overseas and using their own savings.",
                      "next": "Confirm it is really the customer using the account. Look at what happened to the money next."})
    profile = fetch(db, "SELECT * FROM profile_alerts WHERE customer_id=? ORDER BY times_declared DESC LIMIT 1", cid)
    if profile:
        p = profile[0]
        flagged |= {r["txn_id"] for r in fetch(db, """SELECT txn_id FROM transactions WHERE customer_id=? AND substr(txn_time,1,7)=?
          AND kind IN ('transfer_in','cash_deposit','salary','pension')""", cid, p["month"])}
        notes.append({"check": "Income far above profile",
                      "seen": f"{money(p['credit_cents'])} came in during {date.fromisoformat(p['month'] + '-01'):%B}, {p['times_declared']:g} times the {money(p['declared_monthly_cents'])} a month on file.",
                      "innocent": "A redundancy payment, an insurance payout or a new job.",
                      "next": "Ask what changed and update the customer's details if the answer is supported."})
    return notes, flagged


def chart(db):
    """One customer whose deposits all stay below the limit."""
    rows = fetch(db, """SELECT txn_time, amount_cents, branch FROM transactions WHERE customer_id=? AND kind='cash_deposit'
                        AND amount_cents>=500000 ORDER BY txn_time""", EXAMPLE)
    total = sum(r["amount_cents"] for r in rows)
    base, scale = 330, 212 / 1_100_000
    limit = base - 1_000_000 * scale
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 420" width="880" height="420" role="img" aria-labelledby="t d">',
             f'<title id="t">{len(rows)} cash deposits, each under $10,000, that add up to {money(total)}</title>',
             f'<desc id="d">{"; ".join(day(r["txn_time"]) + " " + r["branch"] + " " + money(r["amount_cents"]) for r in rows)}. Fictional customer {EXAMPLE}.</desc>',
             '<style>text{font-family:Segoe UI,system-ui,-apple-system,Roboto,Arial,sans-serif;fill:#102d42}.m{fill:#425d6e;font-size:15px}.v{font-size:17px;font-weight:700}</style>',
             '<rect width="880" height="420" rx="12" fill="#fff" stroke="#d9e2e4"/>',
             f'<text x="36" y="46" font-size="24" font-weight="700">No single deposit reaches $10,000. Together they make {money(total)}.</text>',
             f'<text class="m" x="36" y="74">Fictional customer {EXAMPLE}, a retiree who told the bank to expect no regular cash</text>']
    width, step = 108, 168
    for i, r in enumerate(rows):
        x = 62 + i * step
        h = r["amount_cents"] * scale
        y = base - h
        parts.append(f'<path d="M{x} {base}V{y + 4:.1f}Q{x} {y:.1f} {x + 4} {y:.1f}H{x + width - 4}Q{x + width} {y:.1f} {x + width} {y + 4:.1f}V{base}Z" fill="#1f6fb5"/>')
        parts.append(f'<text class="v" x="{x + width / 2}" y="{y + 26:.1f}" text-anchor="middle" style="fill:#fff">{money(r["amount_cents"])}</text>')
        parts.append(f'<text class="v" x="{x + width / 2}" y="{base + 26}" text-anchor="middle" style="font-size:15px">{day(r["txn_time"])}</text>')
        parts.append(f'<text class="m" x="{x + width / 2}" y="{base + 46}" text-anchor="middle">{escape(r["branch"])}</text>')
    parts += [f'<path d="M36 {base}H844" stroke="#afc2cb"/>',
              f'<path d="M36 {limit:.1f}H844" stroke="#c2521f" stroke-width="2" stroke-dasharray="7 5"/>',
              f'<text class="m" x="844" y="{limit - 9:.1f}" text-anchor="end">Single cash amount that needs a report: $10,000</text>', "</svg>"]
    return "\n".join(parts) + "\n"


def save(path, text):
    """Write the same line endings on every computer."""
    with path.open("w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def render(out, db, queue, alerts, reports, versions, result, key):
    save(out / "split_deposits.svg", chart(db))
    first = {(a["customer_id"], a["check_name"]): a["first_seen"] for a in alerts}
    cases = []
    for q in queue:
        notes, flagged = evidence(db, q["customer_id"])
        order = q["reasons"].split(" + ")
        notes.sort(key=lambda n: order.index(n["check"]))
        c = fetch(db, "SELECT * FROM customers WHERE customer_id=?", q["customer_id"])[0]
        txns = [[t["txn_time"], t["kind"], t["amount_cents"], t["branch"], int(t["txn_id"] in flagged)]
                for t in fetch(db, "SELECT * FROM transactions WHERE customer_id=? ORDER BY txn_time, txn_id", q["customer_id"])]
        cases.append({"id": q["customer_id"], "segment": q["segment"], "points": q["points"], "reasons": order,
                      "first": [first[q["customer_id"], check] for check in order],
                      "largest": q["largest_cents"], "declared": c["declared_monthly_cents"], "notes": notes, "txns": txns,
                      "answer": key[q["customer_id"]]["story"], "real": int(key[q["customer_id"]]["needs_review"])})
    with (out / "settings_test.csv").open(encoding="utf-8", newline="") as f:
        settings = [{"version": r["version"], "found": int(r["split_found"]), "missed": int(r["split_missed"]),
                     "false": int(r["split_false_alarms"])} for r in csv.DictReader(f)]
    # Customers flagged by the first version only, so the page can show what the final version cleared.
    kept = {q["customer_id"] for q in queue}
    extra = [{"id": q["customer_id"], "segment": q["segment"]} for q in
             fetch(database(**FIRST_VERSION), "SELECT customer_id, segment FROM review_queue ORDER BY customer_id") if q["customer_id"] not in kept]
    data = {"cases": cases, "extra": extra, "reports": reports, "versions": versions, "settings": settings,
            "types": dict(db.execute("SELECT segment, COUNT(*) FROM customers GROUP BY segment").fetchall()),
            "customers": db.execute("SELECT COUNT(*) FROM customers").fetchone()[0],
            "transactions": db.execute("SELECT COUNT(*) FROM transactions").fetchone()[0]}
    text = json.dumps(data, separators=(",", ":"), ensure_ascii=False).replace("</", "<\\/")
    page, style, script = ((ROOT / "web" / name).read_text(encoding="utf-8") for name in ("page.html", "style.css", "app.js"))
    save(out / "dashboard.html", page.replace("/*STYLE*/", style).replace("/*SCRIPT*/", script.replace("/*DATA*/ null", text)))
