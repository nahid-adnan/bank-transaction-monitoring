# Bank transaction monitoring: which customers need a closer look?

A bank must report a single cash deposit of $10,000 or more. So what happens when someone brings in **$43,500** over six days and no deposit reaches $10,000?

This SQL and Python portfolio project looks for money laundering warning signs in six months of made-up bank transactions. It ranks the customers a person should review and explains why, in plain English. I completed anti-money laundering checks as a bank officer, and I wanted to show the thinking behind them.

All customers and transactions are fictional. The project contains no real bank data and no bank's internal rules. The synthetic data and implementation were prepared with AI assistance for this demonstration.

![Five cash deposits at four branches, each under $10,000, that add up to $43,500](results/split_deposits.svg)

**[Download the interactive dashboard](https://raw.githubusercontent.com/nahid-adnan/bank-transaction-monitoring/main/results/dashboard.html)** · [SQL](analysis.sql) · [Review queue](results/review_queue.csv) · [15 tests](test_checks.py)

Save the dashboard as an HTML file and open it on your computer. If you see code, use **Code → Download ZIP** on GitHub, extract the archive and open `results/dashboard.html`. No installation or internet connection is needed. Try opening C259, decide what you would do, then select **Show the answer**.

## Power BI version

The same data in four interactive pages. Move three sliders and the split-deposit check runs again on all 400 customers in DAX. The charts use the free Deneb add-on, so open the file while online.

**[Download the Power BI file](power-bi/bank-transaction-monitoring.pbix)**

![Power BI page with three sliders: the rule finds all 10 customers who split their cash and flags no honest customer](power-bi/preview.jpg)

## Findings

| Question | Result | What it means |
| --- | --- | --- |
| Is the $10,000 cash rule enough? | It picked up 3 large deposits. It found none of the 10 customers who split their cash. | The report is a legal duty. It is not a way to find people who avoid it. |
| Can we find split deposits without bothering honest shops? | My first check found 8 of the 10 and also flagged 12 busy cash businesses. Comparing the cash with what each customer told the bank to expect found all 10 and flagged none of the shops. | Ask what is normal for this customer, not only what is large. |
| Can the alerts decide on their own? | No. 34 customers need a review: 24 have a planted pattern and 10 are honest. The three with the largest amounts are all honest house deposits. | A person has to ask, listen and check documents before anyone reaches a conclusion. |

## The four checks

| Check | What it looks for | What could be innocent |
| --- | --- | --- |
| Split cash deposits | Three or more deposits under $10,000 that reach $10,000 within 21 days, above 1.5 times the expected cash | Selling belongings, or a small business with old details on file |
| Money passed straight on | A transfer of $5,000 or more, at least half a month of declared income, with 90% sent out within 48 hours | A house deposit paid to a conveyancer |
| Quiet account wakes up | No activity for 90 days, then a credit of $5,000 or more | Someone back from overseas using their own savings |
| Income far above profile | One month of credits above three times the declared amount, and at least $5,000 | A redundancy payment or an insurance payout |

The first two checks score 3 points and the other two score 2. The points only set the order of the queue. Cash of $10,000 or more goes on a [separate list](results/cash_reports.csv), because that report is due even when nothing looks wrong.

## How I chose the settings

It is easy to tune a check until it looks perfect on one dataset. I compared the options on [20 other generated datasets](try_settings.py) first. Together they contain 200 customers who split their cash and 240 busy cash businesses.

| Split-deposit check | Found | Missed | False alarms |
| --- | ---: | ---: | ---: |
| First version, 7 days | 163 | 37 | 240 |
| Compared with expected cash, 7 days | 163 | 37 | 232 |
| Compared with expected cash, 14 days | 200 | 0 | 37 |
| **Compared with expected cash, 21 days** | **200** | **0** | **1** |
| Compared with expected cash, 28 days | 200 | 0 | 0 |

I chose 21 days. A 28-day window removed only one more false alarm, and a longer window makes it easier for regular takings to hide a short burst of extra cash.

## How the SQL works

1. **Look back from every deposit.** A self-join adds up each customer's smaller cash deposits over the previous 21 days, so a window can start on any day.
2. **Compare with the customer's own profile.** The bank asks what income and cash to expect when an account opens. The checks use those figures, not one limit for everyone.
3. **Follow the money.** For each large transfer in, the query adds up what left in the next 48 hours. Money sent before it arrived does not count.
4. **Measure the silence.** `LAG()` finds the days since the previous transaction, so a quiet account stands out when it starts again.
5. **Test the edges.** The [tests](test_checks.py) check amounts one cent below and exactly on each limit, and times one minute too late. All money is stored in whole cents.

## Limits

- I planted the suspicious patterns using the same ideas as the checks. A result of 24 out of 24 shows that the code works. It does not show how well it would find real crime.
- Real monitoring uses much more, such as who sent the money, where it went, the device used and the customer's history.
- The limits here are my own choices for a demonstration. A bank sets its own from its risk assessment.
- An alert is not an accusation. Someone making unusual deposits may be the victim of a scam and need help.

## Run it yourself

Use Python 3.9+ with SQLite 3.25+ and the standard library. Run these commands in the project folder.

```sh
python run.py
python -m unittest -v
```

To recreate the data, run `python generate.py` first. To repeat the settings comparison, run `python try_settings.py`, which takes about a minute.

[Data generator](generate.py) · [Customers](data/customers.csv) · [Transactions](data/transactions.csv) · [Answer key](data/answer_key.csv) · [Report builder](report.py)

| Output | What each row is |
| --- | --- |
| [Review queue](results/review_queue.csv) | One customer to review, with points and reasons |
| [Alerts](results/alerts.csv) | One check for one customer, with the largest example |
| [Cash reports](results/cash_reports.csv) | One cash transaction of $10,000 or more |
| [Version comparison](results/version_comparison.csv) | One check, with patterns found, missed and false alarms |
| [Settings test](results/settings_test.csv) | One version of the check across the 20 other datasets |

The Australian rules mentioned here come from AUSTRAC: [cash reports of $10,000 or more](https://www.austrac.gov.au/business/core-guidance/reporting/transactions-10000-or-more-ttrs/how-submit-threshold-transaction-report-ttr) and [reporting multiple cash transactions](https://www.austrac.gov.au/business/core-guidance/reporting/transactions-10000-or-more-ttrs/reporting-multiple-cash-transactions).
