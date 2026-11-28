import { DM_Mono, DM_Sans, Fraunces } from "next/font/google";

// sourceWFM type: Fraunces for display, DM Sans for interface text, DM Mono for numbers.
// next/font self-hosts the files, so no request goes to Google at runtime (CSP stays 'self').
// Only the weights in use are loaded (Lighthouse: each Fraunces file is ~37 KB). DM Mono sets numbers,
// mostly below the fold, so it isn't preloaded.
export const display = Fraunces({
  subsets: ["latin"],
  weight: ["500"],
  variable: "--font-display",
  display: "swap",
});
export const sans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "600"],
  variable: "--font-sans",
  display: "swap",
});
export const mono = DM_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
  display: "swap",
  preload: false,
});
