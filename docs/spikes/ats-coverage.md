# ATS field coverage spike

Run 2026-11-27 against 68 seed boards in `data/seeds/tech-companies.csv`
(32 greenhouse, 11 lever, 25 ashby). Re-run with `pnpm spike`.

| Field                                 | Greenhouse | Lever | Ashby |   All |
| ------------------------------------- | ---------: | ----: | ----: | ----: |
| Companies reached                     |         32 |    11 |    25 |    68 |
| Jobs                                  |       7786 |   948 |  2779 | 11513 |
| Salary, any                           |        62% |   59% |   71% |   64% |
| Salary, structured field              |        48% |   28% |   66% |   50% |
| Salary, parsed from text              |        14% |   31% |    5% |   13% |
| Salary in USD                         |        51% |   56% |   65% |   55% |
| Location                              |       100% |  100% |  100% |  100% |
| Remote / hybrid / onsite known        |        33% |  100% |   83% |   50% |
| Remote                                |        24% |   12% |   24% |   23% |
| Employment type known                 |        11% |   98% |  100% |   39% |
| Seniority from title                  |        67% |   57% |   54% |   63% |
| Posted date                           |       100% |  100% |  100% |  100% |
| Median age (days)                     |         52 |   128 |    52 |    56 |
| Older than 45 days                    |        55% |   73% |   54% |   57% |
| Duplicate fingerprints (same company) |         2% |    0% |    1% |    2% |
| Normalize errors                      |          0 |     0 |     0 |     0 |

Notes:

- "Salary, parsed from text" means no structured pay field was set and `parseSalaryText` found a credible range in the description.
- "Older than 45 days" is measured against the quality bar's freshness cutoff, using the feed's own posted or published date.
- Duplicate fingerprints are the same company + normalized title + location appearing more than once on one board.
