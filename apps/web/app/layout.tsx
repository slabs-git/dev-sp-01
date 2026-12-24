import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@samepath/ui/styles.css";
import "./site.css";
import "./phone-type.css";
import "./phone-targets.css";
import "./discovery.css";
import "./share.css";
import "./polish.css";
import "./resume.css";
import "./crafted.css";
import "./billing.css";
import { CookieNotice, cookieNoticeHeadScript } from "./_components/CookieNotice";
import { SiteFooter } from "./_components/SiteFooter";
import { SiteHeader } from "./_components/SiteHeader";
import { SlashToSearch } from "./_components/SlashToSearch";
import { display, sans, serif } from "./fonts";
import { siteUrl } from "@/lib/urls";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "samepath: jobs that fit your skills", template: "%s · samepath" },
  description:
    "See the skills every job asks for, how yours match, and show off what you can do. Free for job seekers.",
  applicationName: "samepath",
  openGraph: { siteName: "samepath", type: "website", locale: "en_US" },
  twitter: { card: "summary_large_image" },
  appleWebApp: { capable: true, title: "samepath", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  // Lets the tab bar and apply bar pad themselves around a phone's home indicator.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F5F0" },
    { media: "(prefers-color-scheme: dark)", color: "#1C1A16" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${sans.variable} ${serif.variable}`}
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
        <SlashToSearch />
      </body>
    </html>
  );
}
