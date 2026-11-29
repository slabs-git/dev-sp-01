import { Inter, Inter_Tight } from "next/font/google";

// samepath type: Inter Tight for headings, Inter for interface text and for numbers (tabular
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
