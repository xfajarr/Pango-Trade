"use client";

import { Fragment, useEffect, useRef, useState } from "react";

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Page-level motion for the landing, all driven by one rAF-throttled scroll handler:
 * - `[data-reveal]` blocks get `.is-in` when they enter the viewport;
 * - `[data-parallax="0.1"]` elements drift against the scroll (positive = further away, moves
 *   slower; negative = closer, moves faster) through the `translate` property, so it composes
 *   with any `transform` an element already animates;
 * - `.lp-hero` gets `--hp` (0..1 as it scrolls out), `.lp-words` light up word by word.
 */
export function useLandingMotion() {
  useEffect(() => {
    const still = reduced();
    const reveal = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (still) reveal.forEach((el) => el.classList.add("is-in"));
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            io.unobserve(e.target);
          }
        }),
      { rootMargin: "0px 0px -10% 0px", threshold: 0.1 },
    );
    if (!still) reveal.forEach((el) => io.observe(el));

    const hero = document.querySelector<HTMLElement>(".lp-hero");
    const layers = Array.from(document.querySelectorAll<HTMLElement>("[data-parallax]")).map((el) => ({
      el,
      speed: parseFloat(el.dataset.parallax || "0"),
      always: el.dataset.parallaxAlways !== undefined,
      y: 0,
    }));
    const words = Array.from(document.querySelectorAll<HTMLElement>(".lp-words"));

    let raf = 0;
    const tick = () => {
      raf = 0;
      const vh = window.innerHeight;
      const wide = window.innerWidth >= 900;
      if (hero) hero.style.setProperty("--hp", clamp(window.scrollY / Math.max(1, hero.offsetHeight), 0, 1).toFixed(4));
      for (const l of layers) {
        // big content blocks only drift on wide screens, where columns leave room for it
        if (still || (!wide && !l.always)) {
          if (l.y !== 0) {
            l.y = 0;
            l.el.style.translate = "";
          }
          continue;
        }
        const r = l.el.getBoundingClientRect();
        if (r.bottom - l.y < -300 || r.top - l.y > vh + 300) continue;
        const centre = r.top - l.y + r.height / 2;
        const y = clamp(-(centre - vh / 2) * l.speed, -140, 140);
        l.y = y;
        l.el.style.translate = `0 ${y.toFixed(1)}px`;
      }
      for (const el of words) {
        const r = el.getBoundingClientRect();
        // lit from when the paragraph's top reaches 85% of the viewport until its bottom reaches 45%
        const p = still ? 1 : clamp((vh * 0.85 - r.top) / (r.height + vh * 0.4), 0, 1);
        const spans = el.children;
        const lit = Math.round(p * spans.length * 1.1);
        for (let i = 0; i < spans.length; i++) spans[i].classList.toggle("on", i < lit);
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    tick();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
}

/**
 * Follows the pointer with `--mx` / `--my` (px, relative to the element) for spotlight effects.
 * With no pointer over it, the spot wanders on its own so touch screens still get the effect.
 */
export function useSpotlight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const still = reduced();
    let raf = 0;
    let visible = false;
    let hover = false;
    let tx = 0.5, ty = 0.5; // target, normalised
    let cx = 0.5, cy = 0.45;
    const paint = () => {
      el.style.setProperty("--mx", `${(cx * el.offsetWidth).toFixed(1)}px`);
      el.style.setProperty("--my", `${(cy * el.offsetHeight).toFixed(1)}px`);
    };
    const loop = (t: number) => {
      raf = visible ? requestAnimationFrame(loop) : 0;
      if (!hover) {
        const s = t / 1000;
        tx = 0.5 + 0.36 * Math.sin(s * 0.42);
        ty = 0.5 + 0.34 * Math.sin(s * 0.58 + 1.1);
      }
      cx += (tx - cx) * (hover ? 0.16 : 0.05);
      cy += (ty - cy) * (hover ? 0.16 : 0.05);
      paint();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const r = el.getBoundingClientRect();
      hover = true;
      tx = (e.clientX - r.left) / r.width;
      ty = (e.clientY - r.top) / r.height;
    };
    const leave = () => { hover = false; };
    paint();
    if (still) return;
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !raf) raf = requestAnimationFrame(loop);
    });
    io.observe(el);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      io.disconnect();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return ref;
}

type Line = string | { t: string; c?: string };

/** Heading whose words rise out of a clip, one after another, when it scrolls into view. */
export function Rise({ as: Tag = "h2", lines, className = "", delay = 0, step = 55 }: { as?: "h1" | "h2" | "h3"; lines: Line[]; className?: string; delay?: number; step?: number }) {
  let n = 0;
  return (
    <Tag className={`lp-riseh ${className}`} data-reveal="words">
      {lines.map((l, li) => {
        const text = typeof l === "string" ? l : l.t;
        const cls = typeof l === "string" ? "" : l.c ?? "";
        return (
          <span className={`ln ${cls}`} key={li}>
            {text.split(" ").map((w, wi) => {
              const d = delay + n++ * step;
              return (
                <Fragment key={wi}>
                  <span className="w"><span style={{ transitionDelay: `${d}ms` }}>{w}</span></span>{" "}
                </Fragment>
              );
            })}
          </span>
        );
      })}
    </Tag>
  );
}

/** Paragraph whose words light up one by one as it scrolls through the viewport. */
export function Words({ text, className = "" }: { text: string; className?: string }) {
  return (
    <p className={`lp-words ${className}`}>
      {text.split(" ").map((w, i) => (
        <span key={i}>{w} </span>
      ))}
    </p>
  );
}

/** Number that counts to its value once it scrolls into view. */
export function CountUp({ to, from = 0, decimals = 0, prefix = "", suffix, ms = 1400 }: { to: number; from?: number; decimals?: number; prefix?: string; suffix?: React.ReactNode; ms?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [v, setV] = useState(from);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced()) {
      setV(to);
      return;
    }
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / ms);
        const eased = 1 - Math.pow(1 - k, 3);
        setV(from + (to - from) * eased);
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, { threshold: 0.6 });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to, from, ms]);
  return (
    <span ref={ref} className="num">
      {prefix}
      {v.toFixed(decimals)}
      {suffix}
    </span>
  );
}
