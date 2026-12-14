"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export interface PromoSlide {
  id: string;
  company: string;
  verified: boolean;
  headline: string;
  pitch: string;
  role: string;
  details: string;
  salary: string | null;
}

const INTERVAL = 7000;

/**
 * The promoted slot under the home page search: one slim, clearly labelled row at a time, so paid
 * roles are seen without pushing the product's own promise below the fold. Built to the WAI carousel pattern: real
 * buttons, "slide 2 of 4" labels, rotation that stops on hover, focus or the pause button, and
 * no rotation at all for people who prefer reduced motion. Every slide says "Promoted".
 */
export function PromoCarousel({ slides }: { slides: PromoSlide[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const [still, setStill] = useState(true);
  const seen = useRef(new Set<string>());
  const sent = useRef(false);
  const count = slides.length;

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setStill(mq.matches);
    const t = setTimeout(sync, 0);
    mq.addEventListener("change", sync);
    return () => {
      clearTimeout(t);
      mq.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    if (count < 2 || paused || held || still) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % count), INTERVAL);
    return () => clearInterval(t);
  }, [count, paused, held, still]);

  // Report each slide once it has been on screen; sent when the page is hidden or left.
  useEffect(() => {
    const id = slides[index]?.id;
    if (id) seen.current.add(id);
  }, [index, slides]);
  useEffect(() => {
    const flush = () => {
      if (sent.current || !seen.current.size || document.visibilityState !== "hidden") return;
      sent.current = true;
      void fetch("/api/promotions", {
        method: "POST",
        keepalive: true,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ seen: [...seen.current] }),
      }).catch(() => undefined);
    };
    document.addEventListener("visibilitychange", flush);
    return () => document.removeEventListener("visibilitychange", flush);
  }, []);

  if (!count) return null;
  const go = (i: number) => setIndex(((i % count) + count) % count);

  return (
    <section className="promo" aria-roledescription="carousel" aria-label="Promoted roles">
      {/* Hovering or focusing anywhere in the carousel holds the current slide. */}
      <div
        className="promo-hold"
        role="presentation"
        onMouseEnter={() => setHeld(true)}
        onMouseLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false);
        }}
      >
        <div className="promo-track" aria-live={paused || held || still ? "polite" : "off"}>
          {slides.map((s, i) => (
            <div
              key={s.id}
              className="promo-slide"
              role="group"
              aria-roledescription="slide"
              aria-label={`${String(i + 1)} of ${String(count)}`}
              hidden={i !== index}
            >
              <span className="promo-tag">Promoted</span>
              <div className="promo-copy">
                <p className="promo-headline">{s.headline}</p>
                <p className="promo-pitch">{s.pitch}</p>
                <p className="promo-role">
                  <strong>{s.company}</strong>
                  {" · "}
                  {s.role}
                  {s.details ? ` · ${s.details}` : ""}
                  {s.salary ? <span className="promo-salary sw-numeric"> · {s.salary}</span> : null}
                </p>
              </div>
              <Link
                href={`/promo/${s.id}`}
                // The route counts a click: prefetching it would count every view.
                prefetch={false}
                className="promo-cta"
              >
                See the role and pay
                <span className="sw-visually-hidden">
                  : {s.role} at {s.company}
                </span>
                <span aria-hidden="true"> →</span>
              </Link>
            </div>
          ))}
        </div>
        {count > 1 ? (
          <div className="promo-controls">
            <button
              type="button"
              className="promo-btn"
              onClick={() => go(index - 1)}
              aria-label="Previous slide"
            >
              ‹
            </button>
            <div className="promo-dots">
              {slides.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  className="promo-dot"
                  aria-label={`Show slide ${String(i + 1)}: ${s.company}`}
                  aria-current={i === index ? "true" : undefined}
                  onClick={() => go(i)}
                />
              ))}
            </div>
            <button
              type="button"
              className="promo-btn"
              onClick={() => go(index + 1)}
              aria-label="Next slide"
            >
              ›
            </button>
            {still ? null : (
              <button
                type="button"
                className="promo-btn promo-pause"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? "Play slides" : "Pause slides"}
              >
                {paused ? "▶" : "❚❚"}
              </button>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
