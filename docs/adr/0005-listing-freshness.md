# 0005. Freshness means "still live in the source"

- Status: Proposed — needs a decision before Phase 1
- Date: 2026-11-27

## Context

The quality bar says "no job older than 45 days shown". The Phase 0 spike (see
[`docs/spikes/ats-coverage.md`](../spikes/ats-coverage.md)) found that **57% of jobs that are live on
employers' own boards were first published more than 45 days ago** (median age 56 days; 73% on Lever).
Many are evergreen or slow-to-fill roles that are still open. Applying the 45-day rule to the posted date
would hide most real, open jobs.

## Options

1. **Hide by posted date (current wording).** Simple, but drops over half of real listings.
2. **Freshness = verified live.** Show a job while its source still lists it (`last_seen_at` within 24 h);
   close it within 24 h of disappearing. Show the posted date honestly and let seekers filter by it.
3. **Option 2, plus a staleness cap**: also hide jobs posted more than N days ago (e.g. 120) unless the
   employer re-confirms them.

## Recommendation

Option 3. It keeps the brand promise ("real and recent") truthful: every job shown is verified open
today, and very old reposts are hidden unless confirmed.

## Consequences

The data-quality dashboard tracks both "verified live within 24 h" (target 100%) and the posted-age distribution.
