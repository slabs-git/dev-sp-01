/**
 * Lighthouse budgets (quality bar: LCP < 2.5 s on mobile, accessibility 100). Runs against a
 * server with data: set LHCI_JOB_PATH to one job's path (CI looks one up after loading demo data).
 *
 * CI starts the server itself and warms every page first (scripts/lhci-warm.mjs), then sets
 * LHCI_SERVER_STARTED=1 so Lighthouse measures that warm server instead of starting a cold one.
 */
const base = "http://localhost:3200";
const paths = [
  "/",
  "/jobs",
  "/jobs?q=engineer&remote=remote",
  "/browse",
  "/companies",
  "/employers",
  "/privacy",
];
if (process.env.LHCI_JOB_PATH) paths.push(process.env.LHCI_JOB_PATH);
if (process.env.LHCI_COMPANY_PATH) paths.push(process.env.LHCI_COMPANY_PATH);

module.exports = {
  ci: {
    collect: {
      ...(process.env.LHCI_SERVER_STARTED
        ? {}
        : { startServerCommand: "pnpm start --port 3200", startServerReadyPattern: "Ready" }),
      url: paths.map((p) => base + p),
      // Three runs per page, each metric judged on its median: one slow run shouldn't fail the build.
      numberOfRuns: 3,
      settings: {
        onlyCategories: ["performance", "accessibility", "best-practices", "seo"],
        chromeFlags: "--no-sandbox --headless",
      },
    },
    assert: {
      // Median of each metric across the runs. ("median-run" judged every metric on the one run with
      // the median performance score, so a single slow LCP could still fail the build.)
      aggregationMethod: "median",
      assertions: {
        "categories:performance": ["error", { minScore: 0.9 }],
        "categories:accessibility": ["error", { minScore: 1 }],
        "categories:best-practices": ["error", { minScore: 0.95 }],
        // Signed-in and filtered pages are noindex on purpose; SEO is asserted on the rest via e2e.
        "categories:seo": ["warn", { minScore: 0.9 }],
        "largest-contentful-paint": ["error", { maxNumericValue: 2500 }],
        "cumulative-layout-shift": ["error", { maxNumericValue: 0.1 }],
        "total-blocking-time": ["error", { maxNumericValue: 200 }],
      },
    },
    upload: { target: "filesystem", outputDir: ".lighthouseci" },
  },
};
