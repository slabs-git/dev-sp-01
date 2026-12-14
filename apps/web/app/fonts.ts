import { Inter, Inter_Tight, Newsreader } from "next/font/google";

// samepath type: Newsreader (a text serif with optical sizes) for page and section headings, so
// the voice reads as edited rather than templated; Inter Tight for the wordmark and big figures, Inter for interface text and for numbers (tabular
// figures, set in CSS). next/font self-hosts the files, so no request goes to Google at runtime
// (CSP stays 'self'). Only the weights in use are loaded.
export const display = Inter_Tight({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-display",
  display: "swap",
});
export const sans = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-sans",
  display: "swap",
});
export const serif = Newsreader({
  subsets: ["latin"],
  weight: ["400", "500"],
  // Upright only: each style is another preloaded file, and page weight is held to an LCP budget.
  style: ["normal"],
  variable: "--font-serif",
  display: "swap",
});
