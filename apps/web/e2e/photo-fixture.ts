import sharp from "sharp";

/**
 * A stand-in headshot for tests and screenshots: an illustrated head-and-shoulders silhouette (not a
 * real person), 600×800 like a phone portrait, with GPS EXIF data that the upload must strip.
 */
export async function illustratedHeadshot(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">
    <rect width="600" height="800" fill="#DCE6D3"/>
    <circle cx="300" cy="300" r="130" fill="#A44A2F"/>
    <path d="M60 800c0-170 110-260 240-260s240 90 240 260z" fill="#3F6B4A"/>
    <path d="M190 250c20-90 200-110 230-10-60-30-150-40-230 10z" fill="#3B2F25"/>
  </svg>`;
  return sharp(Buffer.from(svg))
    .jpeg({ quality: 90 })
    .withExif({ IFD0: { Make: "TestCam", ImageDescription: "GPS 39.7392 N 104.9903 W" } })
    .toBuffer();
}
