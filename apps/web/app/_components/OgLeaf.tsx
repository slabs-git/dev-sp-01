import { LEAF_PATH, LEAF_VIEWBOX } from "@samepath/ui";

/** The leaf for share images (next/og renders plain SVG). */
export function OgLeaf({ size, color = "#3F6B4A" }: { size: number; color?: string }) {
  return (
    <svg viewBox={LEAF_VIEWBOX} width={size} height={size}>
      <path d={LEAF_PATH} fill={color} fillRule="evenodd" />
    </svg>
  );
}
