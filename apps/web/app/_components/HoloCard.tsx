"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Pointer-tracked tilt and foil sheen for a TradingCard. Purely decorative: the card is complete
 * without it, it does nothing for keyboard or touch-scroll, and it stays still for anyone who
 * prefers reduced motion.
 */
export function HoloCard({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const still = useRef(false);
  const frame = useRef(0);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => (still.current = mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => {
      mq.removeEventListener("change", sync);
      cancelAnimationFrame(frame.current);
    };
  }, []);

  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || still.current || e.pointerType === "touch") return;
    const r = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      el.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
      el.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
      el.style.setProperty("--rx", `${((0.5 - y) * 14).toFixed(2)}deg`);
      el.style.setProperty("--ry", `${((x - 0.5) * 18).toFixed(2)}deg`);
      el.dataset.active = "";
    });
  };

  const leave = () => {
    const el = ref.current;
    if (!el) return;
    cancelAnimationFrame(frame.current);
    for (const p of ["--mx", "--my", "--rx", "--ry"]) el.style.removeProperty(p);
    delete el.dataset.active;
  };

  return (
    <div ref={ref} className="holo" onPointerMove={move} onPointerLeave={leave}>
      {children}
    </div>
  );
}
