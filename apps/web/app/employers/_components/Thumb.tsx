/** A small thumbs-up or thumbs-down mark. Decorative: pair it with text. */
export function Thumb({ dir }: { dir: "up" | "down" }) {
  return (
    <svg
      className="thumb"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={dir === "down" ? { transform: "rotate(180deg)" } : undefined}
    >
      <path d="M7 10v10H4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3Z" />
      <path d="M7 10l4-7a2 2 0 0 1 2 2v4h5.5a2 2 0 0 1 2 2.4l-1.3 6.9A2 2 0 0 1 17.2 20H7" />
    </svg>
  );
}
