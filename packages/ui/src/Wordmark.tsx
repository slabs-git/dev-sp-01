/** The samepath wordmark: Inter Tight 700 with a terracotta full stop (the one terracotta moment in the header). */
export function Wordmark({ href = "/" }: { href?: string }) {
  return (
    <a href={href} className="sw-wordmark" aria-label="samepath home">
      samepath
      <span className="sw-wordmark-dot" aria-hidden="true">
        .
      </span>
    </a>
  );
}
