import { CopyLink } from "./CopyLink";
import { NativeShare } from "./NativeShare";

/**
 * Share a public card: the device's own share sheet where there is one, a link per social site, and
 * images sized for posts and stories. Instagram, TikTok and Snapchat have no share-a-link page on the
 * web, so for them the owner downloads the story image and posts it from their phone.
 * Plain links, no third-party scripts: nothing is sent to any site until the person clicks.
 */
const enc = encodeURIComponent;

export function shareLinks(url: string, text: string) {
  const both = `${text} ${url}`;
  return [
    {
      id: "linkedin",
      label: "LinkedIn",
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`,
    },
    { id: "x", label: "X", href: `https://x.com/intent/post?text=${enc(text)}&url=${enc(url)}` },
    {
      id: "facebook",
      label: "Facebook",
      href: `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`,
    },
    { id: "bluesky", label: "Bluesky", href: `https://bsky.app/intent/compose?text=${enc(both)}` },
    {
      id: "threads",
      label: "Threads",
      href: `https://www.threads.com/intent/post?text=${enc(text)}&url=${enc(url)}`,
    },
    {
      id: "reddit",
      label: "Reddit",
      href: `https://www.reddit.com/submit?url=${enc(url)}&title=${enc(text)}`,
    },
    { id: "whatsapp", label: "WhatsApp", href: `https://wa.me/?text=${enc(both)}` },
    { id: "email", label: "Email", href: `mailto:?subject=${enc(text)}&body=${enc(both)}` },
  ];
}

const IMAGES = [
  { format: "wide", label: "Post image", size: "1200 × 630", for: "LinkedIn, X, Facebook" },
  { format: "square", label: "Square", size: "1080 × 1080", for: "Instagram and LinkedIn posts" },
  {
    format: "story",
    label: "Story",
    size: "1080 × 1920",
    for: "Instagram, TikTok, Snapchat stories",
  },
] as const;

export function ShareKit({
  url,
  handle,
  name,
  isOwner,
}: {
  url: string;
  handle: string;
  name: string;
  isOwner: boolean;
}) {
  const text = isOwner ? "Here’s my card on samepath" : `${name}’s card on samepath`;
  return (
    <section aria-labelledby="share-heading" className="card-panel share-kit">
      <h2 id="share-heading" className="panel-label">
        Share {isOwner ? "your" : "this"} card
      </h2>
      <div className="share-primary">
        <NativeShare
          url={url}
          title={text}
          storyImage={isOwner ? `/p/${handle}/share/story` : null}
          fileName={`samepath-${handle}.png`}
        />
        <CopyLink url={url} label="Copy card link" />
      </div>
      {/* One clear action first; the per-site links wait behind a disclosure instead of a wall
          of eight buttons. */}
      <details className="share-more">
        <summary>Share on LinkedIn, X, Bluesky and more</summary>
        <ul className="share-sites" aria-label="Share on">
          {shareLinks(url, text).map((s) => (
            <li key={s.id}>
              <a
                className="share-site"
                data-site={s.id}
                href={s.href}
                target={s.id === "email" ? undefined : "_blank"}
                rel="noopener noreferrer"
              >
                {s.label}
                {s.id === "email" ? null : (
                  <span className="sw-visually-hidden"> (opens in a new tab)</span>
                )}
              </a>
            </li>
          ))}
        </ul>
      </details>
      {isOwner ? (
        <div className="share-images">
          <p className="sw-small sw-muted">
            Images of your card to post anywhere. Instagram and TikTok take the story size.
          </p>
          <ul>
            {IMAGES.map((img) => (
              <li key={img.format}>
                <a
                  className="share-image-link"
                  href={`/p/${handle}/share/${img.format}?download=1`}
                  download={`samepath-${handle}-${img.format}.png`}
                >
                  <span className={`share-thumb share-thumb-${img.format}`} aria-hidden="true" />
                  <span>
                    <strong>{img.label}</strong>{" "}
                    <span className="sw-numeric sw-muted">{img.size}</span>
                    <span className="share-image-for">{img.for}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
