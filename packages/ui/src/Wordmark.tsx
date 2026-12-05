import { LeafMark } from "./LeafMark";

/** The samepath lockup: the leaf mark in fern, then the name in Inter Tight. */
export function Wordmark({ href = "/" }: { href?: string }) {
  return (
    <a href={href} className="sw-wordmark" aria-label="samepath home">
      <LeafMark size={32} className="sw-wordmark-leaf" />
      samepath
    </a>
  );
}
