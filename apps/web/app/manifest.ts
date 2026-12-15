import type { MetadataRoute } from "next";

/**
 * Lets people add samepath to their phone's home screen, where it opens full screen like an app
 * (and where iPhones allow push notifications).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "samepath: jobs that fit your skills",
    short_name: "samepath",
    description: "See the skills every job asks for and where yours fit.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#F7F5F0",
    theme_color: "#F7F5F0",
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
