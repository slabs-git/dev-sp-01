# Build queue

The MVP from the Job Board Build Plan, split into milestones. A scheduled Claude session works through this
file top to bottom: it takes the first milestone not marked done, finishes it to the quality bar
(lint, typecheck, tests, e2e + axe all green), ticks it here, commits and pushes to
`claude/friendly-fermi-lnc1p3`. Decisions it takes on its own go in the milestone's "Decisions" line.

Design: the sourceWFM design system (tokens, Fraunces / DM Sans / DM Mono, Button, Badge, StatCard),
ported into `packages/ui`. samepath uses a Fraunces wordmark, not the sourceWFM sprout mark.

Standing decisions (2026-11-28): US-first; freshness follows ADR 0005 option 3 (shown while live in the
source, closed within 24 h of disappearing, hidden if posted > 120 days ago unless re-confirmed).

## Milestones

- [x] **M1. Design system + site shell.** `packages/ui` with sourceWFM tokens (Linen + Night garden themes
      as CSS variables), fonts via `next/font`, Button, Badge, StatCard, Input, Select, Checkbox, Card,
      EmptyState. Site header (wordmark, nav), footer, home page rebuilt in the system. axe clean in both themes.
- [x] **M2. Ingestion into Postgres.** `apps/worker`: load seeds into `companies`/`sources`, run each
      adapter, upsert on (source_id, external_id), set `last_seen_at`, close jobs unseen for 24 h, apply the
      120-day cap, cross-source dedupe by fingerprint, per-source health (`status`, `error_count`), raw
      payloads saved to disk (R2 later). pg-boss schedule: every board every 6 h. Tests on a real DB.
- [x] **M3. Search + job pages.** `/jobs` server-rendered search: keyword (FTS + trigram), location,
      remote/hybrid/onsite, salary floor, seniority, posted within, company; sort by relevance or newest;
      pagination; URL is the state. `/jobs/[id]/[slug]` detail with salary, source, posted date, apply link
      (sanitised HTML), JobPosting JSON-LD. `/companies/[domain]`. Search p95 < 300 ms on seeded data.
- [x] **M4. SEO.** `sitemap.xml` (jobs, companies, landing pages), `robots.txt`, canonical URLs, Open Graph,
      `noindex` on closed jobs, landing pages by role family, remote and top locations.
- [x] **M5. Accounts.** Auth.js with email magic link (Resend) and Google; sign-in page; session in header;
      account deletion and data export (privacy bar).
- [x] **M6. Saved jobs, saved searches, profile.** Save/unsave, "Saved" page, save the current search with
      daily/weekly alert choice, light profile (headline, skills, target roles, salary floor, locations,
      remote preference, recruiter visibility opt-in).
- [x] **M7. Email alerts.** Worker job builds daily/weekly digests of new matching jobs per saved search,
      sends through Resend (dry-run to file without a key), unsubscribe link, `last_alerted_at`.
- [x] **M8. Employers.** Claim a company by domain-verified email, post a job (salary required, review
      queue), confirm imported listings, stats (views, apply clicks from `events`), takedown request.
- [x] **M9. Admin console.** Role-gated `/admin`: source health, review queue, duplicates, takedowns, abuse
      reports, manual close.
- [x] **M10. Trust, legal, observability.** Report-a-job button, privacy policy and terms drafts (marked for
      lawyer review), cookie notice, Sentry and PostHog behind env vars, event tracking (view, save,
      apply_click), rate limiting on mutations.
- [x] **M11. Launch hardening.** Full e2e journeys (search, save, alert, post-a-job), Lighthouse on job and
      search pages, load test search, security review, README and runbook, deploy configs (Vercel, Render).

## Log

<!-- Each run appends: date, milestone, what shipped, anything blocked. -->

- 2026-11-28 · M1 done. `packages/ui` ports sourceWFM: tokens.css generated from the system's tokens.json
  (Linen + Night garden, system preference with `data-theme` override), Button/ButtonLink, Badge, StatCard,
  Card, Input, Select, Checkbox, EmptyState, Wordmark; contrast tests on every text pairing in both themes.
  Fonts self-hosted through next/font. New header, footer, home (search form, promise, how it works, match
  example), placeholder /jobs and /employers. axe clean on every page in both themes, desktop and mobile.
  Decision: sourceWFM's terracotta-on-terracotta-soft pair is 4.45:1 in Linen (just under AA), so samepath
  sets terracotta badge text in ink with a terracotta dot. The design system itself is unchanged; flagged to the user.

- 2026-11-28 · M2 done. `apps/worker`: seed loader (`pnpm --filter @samepath/worker seed`), one-shot
  `ingest`, and a pg-boss worker (`start`) that ingests every board every 6 h and prunes raw payloads older
  than 30 days daily. Upsert on (source_id, external_id), close after 24 h unseen, reopen on return, close
  all when a board 404s, source health (degraded after 1 error, failing after 3). Raw payloads gzipped to
  disk (`RAW_DIR`). Live run: 68 sources, 11,515 jobs in ~20 s, idempotent on re-run. `@samepath/db/testing`
  gives each test package its own migrated database so parallel suites don't collide.
  Decisions: the 120-day staleness cap is applied at query time (M3), not at ingestion, so history and
  stats keep every row; cross-source dedupe also happens at query time (one row per fingerprint).

- 2026-11-28 · M3 done. `packages/search`: URL-state params (zod, invalid values dropped), Postgres search
  (FTS + trigram on titles, one row per fingerprint, 120-day staleness cap), filters for location, remote,
  seniority, listed pay, annual USD salary floor (hourly annualized), posted within, company; sort by
  relevance, newest or salary; job, company, companies and stats queries; description sanitizer.
  Benchmark on 11.5K live jobs: overall p95 82 ms (bar: 300 ms). Web: `/jobs` (no-JS filter form, mobile
  disclosure), `/jobs/[id]/[slug]` (salary, source, last checked, apply link, JobPosting JSON-LD, closed
  notice + noindex, slug redirects), `/companies`, `/companies/[domain]`, live stats on home. Demo dataset
  (`pnpm --filter @samepath/worker demo`) on `.example` domains drives 54 e2e tests including axe on every
  page in both themes; CI e2e job now has Postgres.
  Decisions: salary floor compares USD only (US-first); filtered and paginated result pages are noindex.

- 2026-11-28 · Design system fix (user request). sourceWFM `terracotta-soft` (Linen) lightened from #F2DDD0
  to #F4E1D5 in the design system itself, so terracotta text on it is 4.6:1 (was 4.45:1). samepath's tokens
  re-synced; terracotta badges use the system's own terracotta text again, and the contrast test covers the pair.

- 2026-11-28 · M4 done (scheduled run). 180 landing pages (15 role families × all, remote, 10 top cities) at
  `/browse/[slug]` with title-only phrase matching, a pay summary (median and middle half of USD listings),
  top hiring companies and related links; `/browse` hub; popular searches on home; footer links.
  `sitemap.xml` (open jobs, companies, landing pages with ≥ 3 jobs: 104 of 180 on live data; 8.6K URLs),
  `robots.txt`, site-wide Open Graph + Twitter card, a generated share image in Linen. Thin landing pages
  render but are noindex. 74 e2e tests green, including axe on the new pages in both themes.
  Decisions: landing pages match job titles only (description matches inflated "product manager" to 6K of
  8K jobs); landing-page counts are cached for an hour, keyed by database so caches never cross databases.
  Note: our seed list leans toward AI labs, so pay summaries run high (data engineer median $259K).

- 2026-11-28 · M5 done (scheduled run). Auth.js v5 with the Drizzle adapter on our own tables, database
  sessions (30 days). Email magic links (24 h, single use) through `packages/email`: Resend when
  `RESEND_API_KEY` is set, otherwise JSON files in an outbox folder (dev and e2e read links from there).
  Google sign-in turns on when `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET` are set. `/signin`, check-email page,
  header shows Sign in or Account, `/account` with sign out, JSON data export and immediate account deletion
  (cascade; activity events kept but unlinked). Open-redirect guard on `next`. CSP form-action allows
  accounts.google.com. 102 e2e tests green (sign-in, single-use links, export, sign-out, deletion, axe).
  Blocked on the user (worked around): Resend API key and a verified sending domain; Google OAuth client.

- 2026-11-28 · M6 done (scheduled run). `packages/members`: saved jobs (idempotent, records a save event,
  closed jobs kept 30 days), saved searches (no page/sort, deduped, max 20, daily/weekly/off, first alert
  only covers jobs after saving), profile preferences and experience blocks with skills resolved against
  the shared skills table (synonyms honoured, unknown skills added as "unreviewed"). Web: Save toggles on
  results and job pages (no-JS forms, sign-in round trip), "Email me new jobs for this search", `/saved`
  with jobs and searches tabs, `/profile` with blocks and preferences; header shows Saved, Profile, Account.
  114 e2e tests green twice, axe on every new page in both themes.
  Decisions: turned off two jsx-a11y lint rules that can't see htmlFor/id pairs (axe covers them at
  runtime); e2e waits for streamed <title> before auditing.

- 2026-11-28 · M7 done (scheduled run). `runAlerts` in `packages/members`: due saved searches (daily after
  20 h, weekly after 6.5 days; deleted users skipped) get the open jobs first seen since their last alert,
  newest first, up to 10 with a "See all N" link; nothing new sends nothing but moves the window; a failed
  send leaves the window so the next run retries. Email in the samepath voice with RFC 8058 one-click
  unsubscribe headers. Signed (HMAC) unsubscribe links: `/alerts/unsubscribe` confirms on a button (mail
  scanners can't unsubscribe people by opening links), `/api/alerts/unsubscribe` takes mail apps' one-click
  POST. Worker: `pnpm --filter @samepath/worker alerts daily|weekly`, and pg-boss schedules daily at 14:07 UTC
  and weekly Mondays 14:13 UTC (9 am in New York). Verified end to end into the outbox. 124 e2e green.
  Blocked on the user (worked around): Resend key and sending domain, so alerts go to the outbox for now.

- 2026-11-28 · M8 done (scheduled run). Migration 0001: `company_members`, and on jobs `review_status`,
  `review_note`, `employer_confirmed_at`, `hidden_at`, `hidden_reason`. `packages/employers`: claim by
  verified email domain (subdomains count, free-mail domains refused, unknown domains create a company, first
  member is owner, claiming marks the company verified); listings with 30-day views, apply clicks and saves;
  confirm and remove (removal survives re-imports); direct posts with required, sanity-checked USD salary
  and https apply link, queued as pending. Search, company counts, stats and sitemap hide removed jobs and
  unapproved posts; pending posts are visible only to their company, 404 for everyone else. Views are
  recorded on job pages (crawlers skipped) and apply clicks through `/jobs/[id]/apply`, which redirects to
  the employer. Pages: `/employers` (state-aware CTA), `/employers/claim`, `/employers/dashboard`,
  `/employers/post`. 136 e2e green twice; shared `audit()` waits for streamed titles before axe.
  Decisions: the magic-link email is the domain verification (no second email). Approval of direct posts
  arrives with the admin console (M9).

- 2026-11-28 · M9 done (scheduled run). Migration 0002: `reports`. `packages/admin`: grant admin by email
  (CLI only: `pnpm --filter @samepath/worker admin you@example.com [--revoke]`), overview counts, review
  queue (approve dates the post today; reject needs a note the employer sees), source health worst-first with
  stale detection and pause/resume, reports (remove resolves every open report on the job; dismiss closes
  one), duplicate groups and the duplicate rate, removed listings with restore, remove any job by id.
  `/admin` with six tabs is a 404 for everyone but admins; the account page links admins to it.
  e2e: admin tests run as their own Playwright project after desktop and mobile (they change listings);
  a global setup clears leftover e2e-* companies and resets feeds so every run starts from the demo data.
  143 e2e green. Also fixed: slug-less /jobs/<id> no longer redirects to a removed listing.

- 2026-11-28 · M10 done (scheduled run). "Report this job" on every listed job page (works signed out,
  reasons + details, feeds the admin Reports tab). Privacy policy and terms drafts at `/privacy` and
  `/terms`, flagged "Draft for legal review" with [PLACEHOLDERS] for legal name, address, contact email,
  liability cap and governing law; linked from the footer and sitemap. Cookie notice: one sign-in cookie,
  no consent needed, dismissal kept in localStorage. `packages/ops`: Postgres fixed-window rate limits
  (sign-in links per email 5/h and per IP 20/h, reports per IP 10/h, direct posts per company 20/day, saved
  searches per user 30/h; each overridable with RATE_LIMIT_<NAME>; pruned daily by the worker); server-side
  PostHog events with pseudonymous ids and no person profiles (job_viewed, job_saved, apply_clicked,
  search_saved, signed_up, job_reported, job_posted), off without POSTHOG_KEY; Sentry error reports from
  Next's onRequestError through the envelope API, off without SENTRY_DSN. 155 e2e green.
  Decisions: analytics is server-side and cookieless, so there is no consent banner; Sentry without the SDK
  keeps the CSP and bundle unchanged. Needs the user: lawyer review of both drafts and the placeholders.

- 2026-11-28 · M11 done (scheduled run). Cross-role journeys in e2e (job seeker: search, save, saved search,
  a real alert run into the outbox, open the emailed job, apply, unsubscribe; employer: claim, post, admin
  approval, a seeker finds and applies, stats update). Lighthouse on nine pages with live data, three runs
  each: performance 98–99, accessibility 100, LCP 0.6–0.9 s (fixed on the way: the client-rendered cookie
  notice was the 2.6 s LCP element; unused font weights; heading order; feeds' div-wrapped lists). Load test
  (`tools/loadtest`): ~92 req/s per Node process, 0 errors, search p95 299 ms at 20 concurrent. Security
  review in `docs/security-review.md` (one low finding fixed: apply links of posts in review), performance
  report in `docs/performance.md`, runbook in `docs/runbook.md`, deploy configs `render.yaml` (worker, runs
  migrations) and `apps/web/vercel.json`, README rewritten, CI runs Lighthouse on a real job page.
  All 11 milestones done. Needs the user before launch: hosting accounts (Vercel, Render, Neon), a Resend
  API key and verified sending domain, Google OAuth client (optional), Sentry and PostHog keys (optional),
  lawyer review of the privacy policy and terms (and their placeholders), and a penetration test.

- 2026-11-28 · Public profile cards (user request after M11). Opt-in public pages at `/p/<handle>`, styled
  as collectible cards in sourceWFM materials: a main card (name, rarity gems, arch art seeded from the
  handle, signature skill, years / skills / outcomes / measured stats, a skill-type "energy" bar), a deck of
  cards for the experience blocks (numbered, skills with 1–3 stars by how often they recur, measured
  outcomes marked), and achievements earned from real data. Rarity (Common to Legendary) follows profile
  strength, scored from ten checks; the owner sees a strength meter and the steps worth the most points on
  /profile, where they also set the handle, display name, finish (fern, terracotta, ochre, sage, bark) and
  whether search engines may list the card. Pointer-tracked tilt and foil sheen (still under
  prefers-reduced-motion; foil never sits over text), a per-card share image, and opted-in cards in the
  sitemap. Privacy: off by default, noindex by default, never shows email, salary floor or recruiter
  visibility; 404 when off or the account is deleted; handles unique (case-insensitive) with a reserved
  list. Logic in `packages/members` (`card.ts`, `public-profile.ts`, migration 0004); demo cards load with
  `worker demo`. Also fixed: outcomes split on new lines only (commas inside an outcome survived as two),
  and footer links wrap at phone width (360 px had horizontal scroll). 170 e2e green.

- 2026-11-28 · Cards reward completion and verification, not tenure (user request: "people feel proud no
  matter how their work history looks"). Scoring is now 65 points for completion (headline, target roles,
  where to work, a first and second block of any kind, an outcome on every block, one outcome with a
  number, five skills) and 35 for verification (first, second and third proof). Years, seniority and job
  count earn nothing; career breaks never need outcomes or proof. Tiers renamed as growth, not scarcity:
  Seed, Sprout (30), Bloom (55), Grove (75), Evergreen (90). Card stats are Blocks, Skills, Outcomes,
  Verified (no Years). Tenure achievements (Long haul, Veteran) and the tech-only Polyglot are gone;
  new ones are open to anyone (First card, Every story told, Always learning, Giving back, Whole story,
  Verified, Vouched for, Fully complete). New block kinds: Volunteering and Career break; Education is
  shown as Learning, Experience as Work.
  Verification (`packages/members/src/verification.ts`, table `block_verifications`, migration 0005): a
  work-email link (free mail refused; only the domain is shown) or a vouch from someone who knows the
  work (colleague, manager, someone they managed, client, teacher or mentor, teammate, other), which covers
  freelance, gig, volunteer and informal work. Recipients need no account; confirming is a deliberate
  button press on `/verify/<token>` (noindex, no-referrer); tokens are 256-bit and stored as SHA-256;
  links expire (7 days for work email, 30 for vouches); one vouch per person per profile, no self-vouch,
  five open requests per block, 20 requests per user per day. Owners see and can withdraw or remove
  requests. Emails and names of people who vouch are never shown. 178 e2e green.

- 2026-11-28 · Headshots on cards (optional). The card's art window now holds an arch-shaped portrait
  frame sized for a head-and-shoulders photo; without a photo it shows initials, so a card without one is
  complete. Upload on /profile (JPG, PNG or WebP, up to 5 MB): sharp decodes and re-encodes it (only real
  images get through), turns it upright, crops a 480 px square around the most interesting region and
  saves a ~40 KB JPEG with all metadata dropped, GPS included. Stored in Postgres (`profile_photos`,
  migration 0006), so there's no storage service to run. Served at `/p/<handle>/photo?v=<hash>` (immutable
  cache) only while the card is public; the owner's preview comes from `/profile/photo` (private,
  no-store). The share image uses the photo too. 20 uploads per user per day. 182 e2e green.
  Open: there is no way yet for admins to take down an inappropriate photo; worth adding before launch.

- 2026-11-28 · Employer control panel, open-to-work matching, photo moderation.
  Dashboard: a "Needs you" strip first (strong matches to review, posts not approved, imported roles to
  confirm, live roles without pay), each linking to where it's done; 30-day tiles (views, apply rate vs
  the samepath average, saves, strong matches); roles as rows with a 14-day views chart, views, apply
  rate, saves and matches, filtered Active / Closed.
  Role page (`/employers/jobs/<id>`): views chart, apply rate vs site, saves, pay against the median of
  similar open roles (needs 5), strong matches and invites; listing health checklist with fixes; the
  skills we read from the listing; open-to-work candidates ranked by skill match, then verification and
  profile completeness, each with matched and missing skills, tier, verification, work preference and
  recent blocks, and "Invite to apply" with an optional note. Invites go out by email from samepath; the
  employer never sees the address. Employers never see photos, emails or salary floors; candidates whose
  floor is above the role's pay are left out quietly. 50 invites per company per day.
  Matching: skills extracted from listing text with the card dictionary plus aliases (k8s = Kubernetes),
  with ambiguous words (Go, R, Excel, Swift) counted only in their exact spelling.
  Candidates: the recruiter toggle is now "Open to work", and invitations show on /profile.
  Admin: a Photos tab. New and replaced photos queue unreviewed; "Looks fine" approves the exact version
  seen; "Take down" removes it with a plain reason the member sees on their profile until they upload
  again. Migration 0007 (job_invites, photo review fields). 187 e2e green.
  Known: profile locations split on commas, so "Denver, CO" becomes two entries; worth fixing.

- 2026-11-28 · Home as prime real estate, the job feed, notifications, invite replies, location fix.
  Home: a promoted carousel at the top (WAI carousel pattern: real buttons, "slide 2 of 3", rotation
  that holds on hover or focus, a pause button, no rotation for reduced motion; every slide says
  "Promoted"; server-rendered first slide), then the search, then a feed with For you (matched to the
  profile's skills, each card says why), Latest and Trending (saves, applies, views this week), with
  "company opened N roles this week" moments woven in, and a side rail. Employers propose a promotion
  for a live role (headline, pitch, 7/14/30 days, live preview) at /employers/promote; admins approve
  or reject with a note; it rotates fairly (order changes hourly), stops when the role closes, can be
  paused, and reports impressions (slides actually shown, reported once per page view), clicks and click
  rate. 3 running at once per company. Payment isn't built: promotions are free until pricing is
  decided.
  Notifications: a bell with an unread count; /notifications grouped by day; types: employer invites,
  replies to invites you sent, new jobs that match your skills (daily, after the morning ingest), new
  jobs for saved searches (alongside the email), saved jobs that closed, verifications and vouches,
  account notices. Web push via a service worker, on per device, with per-type mutes (account notices
  can't be muted); off until VAPID keys are set (.env.example). Repeats collapse by key; read ones are
  pruned after 90 days.
  Invites: candidates can reply "Not interested"; the employer sees it on the role page and gets a
  notification. Candidate cards show recent activity; equal matches rank recently active people first.
  Locations: "Denver, CO" stays one place; semicolons and new lines separate places. 200 e2e green.

- 2026-11-29 · UI pass after a visual audit (desktop and phone screenshots of every main page).
  Navigation: links show the current section; on phones the header is one line and a tab bar is fixed
  to the bottom (Home, Jobs, Saved, Notifications, Profile when signed in; Home, Jobs, Companies, For
  employers when not), with 56 px targets, safe-area padding and room left at the end of each page.
  Search on phones: role and location stay visible, the other filters fold behind "More filters"
  (a checkbox and label, so no JavaScript; open when any are applied), and results reach the first
  screen. Job cards: a company monogram in an arch, one colour per company. Job page: "How you match"
  with the skills the listing names that are and aren't on your profile (prompts when signed out or
  without skills). New profiles lead with the first block and a short welcome; the card follows, and
  leads again once there's a block. Employer landing page: what employers get (control panel, open-to-work
  candidates, home page promotion, a fair first look). E2E setup clears test members from earlier runs.
  212 e2e green.

- 2026-11-29 · Phone pass, measured on true phone emulation (Pixel 7) across every page.
  Fixed: a page-wide overflow on /profile (a 16 px file input in a grid cell) and on the admin Sources
  tab (a visually hidden label escaping a scrolling table), both of which made phone browsers zoom out
  and misplace taps; a permanent e2e test now asserts no page is wider than the screen. The tab bar's
  CSS class no longer collides with page tabs. Job pages keep pay and Apply in a bar above the tab bar.
  People who manage a company get a Hiring tab in place of Saved. Stat tiles sit two to a row; page
  tabs scroll sideways; tick rows, expanders and standalone links are at least 44 px; form fields use
  16 px text so iPhones don't zoom. Installable: web manifest, maskable icons, apple touch icon,
  viewport-fit=cover with safe-area padding; the favicon now uses the arch motif. 218 e2e green.

- 2026-11-29 · Recruiter tools: what happens after a match.
  Pipeline: each role has Matches and Pipeline views. Shortlist from the matches (or invite, which
  adds them as contacted); stages are shortlisted, contacted, interviewing, hired, passed; a board
  per role and a page per candidate. The team's notes and thumbs up/down are private to the company.
  If someone turns "open to work" off, the team keeps their name and its own notes, nothing else.
  Conversations: an invite is still one note. The candidate replies "I'm interested" (optionally with
  a message) and a thread opens at /invitations/[id]; both sides get a notification, and an email for
  the first message of a burst. The candidate can end it; their address is never shown. Declining or
  ending moves them to passed.
  Team seats: owners and recruiters invite teammates by email (company domain only, link good for 14
  days, token stored hashed). Recruiters run every role; hiring managers see only the roles they're
  added to, where they vote and leave notes. Posting, promoting, inviting, messaging and moving
  stages stay with recruiters; a role you're not on is a 404.
  New-match alerts: the daily worker job records strong matches per live role and tells that role's
  team once (bell, push, and one email per person; mutable). New matches are flagged for 3 days.
  Dashboard: pipeline count per role (in place of saves), "waiting on a reply" under Needs you, and
  a hiring manager's dashboard is just their roles. Migration 0009. 226 e2e green. E2E setup now refuses to run against a database holding real jobs.

- 2026-11-29 · Recruiter tools, part two.
  Find candidates: search everyone open to work by skills, place, arrangement, verified work and
  card tier; shortlist straight into a role; saved searches (10 per person) count who's new or
  updated since you last looked. Outreach: invite templates shared by the team (20 per company,
  {first_name}/{role}/{company} filled in); invites record when the candidate opens them on
  samepath; response rate and reply time per role and against the samepath average; candidates can
  say why they're passing (pay, location, timing, role, company, other), shown to employers as
  totals only. Handoff: once interested, a candidate can share (and stop sharing) their email with
  the employer; a role's pipeline downloads as CSV (formula-safe, emails only where shared).
  Outcomes: record a role as filled through samepath (pick the hire from the pipeline), filled
  another way, or not filled; direct posts close; the dashboard shows hiring results for 90 days
  and nudges when someone is marked hired with no outcome. Company page: an About section the
  company writes, plus measured facts for verified employers (share of roles listing pay, typical
  reply time to candidates, hires through samepath), each shown only with enough data. A Hiring
  sub-navigation (Roles, Find candidates, Outreach, Team, Company page). Migration 0010.
  E2E setup also clears templates, outcomes, company descriptions and test promotions between runs.
  233 e2e green.
