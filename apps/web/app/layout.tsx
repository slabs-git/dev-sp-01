import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@samepath/ui/styles.css";
import "./site.css";
import { CookieNotice, cookieNoticeHeadScript } from "./_components/CookieNotice";
import { SiteFooter } from "./_components/SiteFooter";
import { SiteHeader } from "./_components/SiteHeader";
import { display, mono, sans } from "./fonts";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: { default: "samepath: tech jobs that show their pay", template: "%s · samepath" },
  description: "Tech jobs that are real, recent and show their pay. Free for job seekers.",
  applicationName: "samepath",
  openGraph: { siteName: "samepath", type: "website", locale: "en_US" },
  twitter: { card: "summary_large_image" },
  appleWebApp: { capable: true, title: "samepath", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  // Lets the tab bar and apply bar pad themselves around a phone's home indicator.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F6F1E7" },
    { media: "(prefers-color-scheme: dark)", color: "#1C1A16" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${sans.variable} ${mono.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* Sets data-cookie-seen before paint; inline scripts are allowed by the CSP. */}
        <script dangerouslySetInnerHTML={{ __html: cookieNoticeHeadScript }} />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
        <CookieNotice />
      </body>
    </html>
  );
}
