import type { MetadataRoute } from "next";

/**
 * Lets people add samepath to their phone's home screen, where it opens full screen like an app
 * (and where iPhones allow push notifications).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "samepath: tech jobs that show their pay",
    short_name: "samepath",
    description: "Tech jobs that are real, recent and show their pay.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#F6F1E7",
    theme_color: "#F6F1E7",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      { name: "Search jobs", url: "/jobs" },
      { name: "Saved jobs", url: "/saved" },
      { name: "Notifications", url: "/notifications" },
    ],
  };
}
