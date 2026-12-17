# Security review

Pre-launch review of samepath against the build plan's security and privacy bar (OWASP Top 10,
parameterized SQL, rate limiting, CSP, secrets out of the repo). Reviewed 28 November 2026 at commit
range M1–M11. A professional penetration test is still required before public launch.

## Summary

No open high or medium findings (see the second review below, which found and fixed some). One low
finding was fixed during the first review (apply links of posts
awaiting review). Five items are accepted risks or need action outside the code, listed at the end.

## What was checked

| Area                         | How samepath handles it                                                                                                                                                                                                                                                                                                                                                                                                                                       | Status                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Injection (A03)              | All queries go through Drizzle with bound parameters. The only `unsafe()` call is the test helper creating a database whose name is validated against `^[a-z0-9_]+$`. LIKE patterns escape `%`, `_` and `\`.                                                                                                                                                                                                                                                  | OK                              |
| XSS (A03)                    | React escapes all text. Third-party job descriptions pass through `sanitize-html` (allow-list of tags, `href` only, http/https/mailto, every link `rel="nofollow noopener noreferrer"`). JSON-LD escapes `<`. Direct posts are plain text converted to HTML with escaping. Emails escape every interpolated value.                                                                                                                                            | OK                              |
| Broken access control (A01)  | Every server action checks its own authorization: `requireUserId` for member data, `isMember` for employer actions (company id comes from the form, membership from the database), `requireAdmin` for admin actions. Saved searches, blocks and saved jobs are always filtered by the signed-in user. The admin console is a 404 for non-admins. Posts awaiting review and removed listings are a 404 for everyone outside the company, apply links included. | OK (fixed one low issue, below) |
| Authentication (A07)         | Auth.js with one-time magic links (24 h, single use, tested) and optional Google. Database sessions; cookies are `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS. No passwords stored. Sign-in links rate limited per address (5/h) and per IP (20/h).                                                                                                                                                                                                          | OK                              |
| CSRF                         | Server actions are POST-only and Next.js checks the `Origin` header against the host. One-click unsubscribe and unsubscribe links carry an HMAC signature; unsubscribing needs a button press (mail scanners can't trigger it).                                                                                                                                                                                                                               | OK                              |
| Open redirect                | `next` and `back` parameters go through `safeRedirect` (same-site paths only; `//host` and absolute URLs rejected, tested). The apply route only redirects to the job's stored `http(s)` apply URL.                                                                                                                                                                                                                                                           | OK                              |
| Security headers             | CSP (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self' accounts.google.com`), HSTS with preload, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options: DENY`, no `X-Powered-By`. Tested in e2e.                                                                                                                                                                                                        | OK, see accepted risk 1         |
| Rate limiting                | Postgres fixed windows on sign-in links, reports, direct posts and saved searches; env-overridable; pruned daily.                                                                                                                                                                                                                                                                                                                                             | OK                              |
| Secrets                      | None in the repository (`git grep` for common key formats is clean; `.env*` ignored except `.env.example`). Secrets come from the hosts' secret stores. CI scans with TruffleHog and Semgrep.                                                                                                                                                                                                                                                                 | OK                              |
| Dependencies (A06)           | `pnpm audit --prod` reports no known vulnerabilities. Dependabot is configured for npm and GitHub Actions.                                                                                                                                                                                                                                                                                                                                                    | OK                              |
| Privacy                      | Data export and immediate deletion in `/account`; salary floor never exposed to employers; recruiter visibility is opt-in; analytics is server-side, pseudonymous, cookieless and off by default; unsubscribe works without signing in.                                                                                                                                                                                                                       | OK                              |
| Logging and monitoring (A09) | Server errors are logged and, with `SENTRY_DSN`, reported to Sentry; ingestion failures are tracked per source and shown in the admin console.                                                                                                                                                                                                                                                                                                                | OK, see accepted risk 4         |

## Fixed during the review

- **Low: apply links of posts awaiting review were reachable.** `/jobs/<id>/apply` redirected to the
  employer's apply URL for posts still in review (it only skipped counting the click). It now returns
  404 for anything not approved, like the job page. Covered by an e2e test.

## Second review (29 November 2026, before the Vercel launch)

A second pass, reading every server action and route handler, found issues the first review missed.
All are fixed and covered by tests unless noted.

- **High: sign-in links weren't rate limited at the Auth.js endpoint.** The limits lived only in the
  form's server action, so POSTing to `/api/auth/signin/resend` sent unlimited links. The limits now
  run in Auth.js's `signIn` callback, which covers every path before a token is made or a mail sent.
- **Medium: open redirect via `/signin?next=/%09/evil.com`.** Browsers strip tabs, so `/\t/evil.com`
  became `//evil.com`. `safeRedirect` now rejects control characters and backslashes and requires the
  resolved URL to stay on our origin.
- **Medium: unreviewed job posts listed matching candidates.** A new company could post roles with
  varied pay ranges that never pass review and see who drops out, revealing private salary floors.
  Candidate matches and match counts now only exist for live (approved, open) listings.
- **Low: push subscriptions accepted any https URL**, which the server and worker later POST to.
  Only the browser push services (FCM, Mozilla, Apple, Windows) are accepted now.
- **Low: promotion clicks** counted router prefetches, unapproved promotions and scripted repeats.
  Prefetches are ignored, only approved promotions count, and counted clicks are limited per IP.
- **Low: public photos were cached for a year**, so a takedown or a card made private kept showing
  in caches. They're cached for an hour now.

Still open, by decision or for later:

- Photos are moderated after they go live (by design, see the build log); consider holding a new
  photo off the public card until it's approved.
- Verification and vouch emails can go to any address with some user-written text in them, limited to
  20 a day per account. Add a per-recipient limit before opening sign-ups widely.
- The data export (`/account`) leaves out photos, notifications, verification requests, invites and
  push subscriptions. Add them before relying on it for GDPR access requests.
- The free-mail domain list used for company claims is short (16 domains); companies with a
  disposable or free domain can claim a page. Consider admin approval of new companies.

## Accepted risks and follow-ups

1. **CSP allows `'unsafe-inline'` scripts.** Next.js needs inline bootstrap scripts unless every request
   gets a nonce, which would make all pages dynamic and uncached. Mitigated by sanitizing all third-party
   HTML and having no user-supplied script contexts. Revisit with nonce-based CSP if static caching is
   given up anyway.
2. **Apply URLs point off-site by design.** Imported apply URLs come from employers' own hiring systems;
   direct posts require `https` and are reviewed by an admin before going live.
3. **The `/jobs/<id>/apply` click counter can be inflated** by scripted requests. Counts are informational
   for employers, not billing; add per-IP de-duplication before any pricing depends on them.
4. **No alerting yet.** Errors reach Sentry once configured, but nobody is paged. Set Sentry alert rules
   and an uptime monitor on `/robots.txt` before launch (see the runbook for why not `/jobs`).
5. **Penetration test and legal review** are still required by the plan before public launch.
