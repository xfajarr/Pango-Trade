"use client";

import { useEffect, useRef } from "react";

// [dot colour, colour a dot flares to]
const TONES = {
  orange: ["255, 120, 40", "255, 200, 155"],
  up: ["52, 211, 153", "170, 245, 210"],
  down: ["248, 96, 122", "255, 180, 192"],
} as const;

/**
 * Faint orange dot matrix that glows from one point and fades out, with a slow, uneven twinkle.
 * Purely decorative: sits behind a frame's content, pauses off screen, and stays still for reduced motion.
 */
export function DotGlow({ origin = [0.5, 0.5], reach = 0.75, strength = 1, glow = true, tone = "orange", gap = 12 }: { origin?: [number, number]; reach?: number; strength?: number; glow?: boolean; tone?: "orange" | "up" | "down"; gap?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ox0, oy0] = origin; // primitives, so a fresh array each render doesn't restart the effect

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const GAP = gap;
    const [base, hot] = TONES[tone];
    let w = 0, h = 0, dpr = 1, raf = 0, last = 0, visible = true;
    let dots: { x: number; y: number; base: number; speed: number; phase: number }[] = [];

    const layout = () => {
      const r = cv.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width; h = r.height;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      const ox = ox0 * w, oy = oy0 * h, R = reach * Math.max(w, h);
      dots = [];
      for (let y = GAP / 2; y < h; y += GAP) {
        for (let x = GAP / 2; x < w; x += GAP) {
          const d = Math.hypot(x - ox, y - oy) / R;
          if (d >= 1) continue;
          // deterministic jitter so some dots sit brighter than their neighbours
          const n = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
          // a second, unrelated hash drives the twinkle so neighbours blink out of step
          const m = Math.abs(Math.sin(x * 39.3468 + y * 11.135) * 24634.6345) % 1;
          dots.push({ x, y, base: Math.pow(1 - d, 1.8) * (0.45 + 0.55 * n), speed: 0.7 + m * 2.2, phase: m * Math.PI * 2 });
        }
      }
    };

    const draw = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const ox = ox0 * w, oy = oy0 * h, R = reach * Math.max(w, h);
      if (glow) {
        const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, R);
        g.addColorStop(0, `rgba(${base}, ${0.09 * strength})`);
        g.addColorStop(1, `rgba(${base}, 0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      for (const d of dots) {
        // sharpened sine: most of the time a dot rests dim, then briefly flares
        const wave = 0.5 + 0.5 * Math.sin(t * 0.001 * d.speed + d.phase);
        const tw = still ? 0.8 : 0.18 + 1.1 * wave * wave * wave;
        const a = Math.min(1, d.base * tw * 0.6 * strength);
        if (a < 0.015) continue;
        // brightest dots warm toward peach, the rest stay orange
        ctx.fillStyle = d.base * tw > 0.6 ? `rgba(${hot}, ${a})` : `rgba(${base}, ${a})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible || t - last < 50) return; // ~20fps is plenty for a twinkle
      last = t;
      draw(t);
    };

    layout();
    draw(performance.now());
    const ro = new ResizeObserver(() => { layout(); draw(performance.now()); });
    ro.observe(cv);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(cv);
    if (!still) raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
  }, [ox0, oy0, reach, strength, glow, tone, gap]);

  return <canvas ref={ref} className="dot-glow" aria-hidden="true" />;
}
