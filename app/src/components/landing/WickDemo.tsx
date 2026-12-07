"use client";

import { useEffect, useRef, useState } from "react";

// One price path on a 560 x 170 canvas: drifts down, a wick stabs to y=152, then it recovers and
// ends well above entry. The liquidation price / floor sits at y=128, so the wick crosses it at x=244.
const FULL = "M24 62 C 70 56, 110 74, 150 80 S 214 92, 238 104 L 250 152 L 262 106 C 300 88, 340 78, 384 62 S 470 36, 520 30";
const PRE = "M24 62 C 70 56, 110 74, 150 80 S 214 92, 238 104 L 244 128"; // up to the crossing
const REST = "M244 128 L 250 152 L 262 106 C 300 88, 340 78, 384 62 S 470 36, 520 30"; // what the perp never saw
const LOOP = 10000;
const DRAW = 0.6; // share of the loop spent drawing; the rest holds the result

/**
 * The same price path, twice. Top lane: a normal perp, closed the moment the wick touches its
 * liquidation price. Bottom lane: Pango, which rides through the wick and settles at expiry.
 * Both lanes are drawn by one clock so they stay in step. `onPhase` reports the story beat:
 * 0 running, 1 wick hits, 2 price recovering, 3 settled.
 */
export function WickDemo({ onPhase }: { onPhase?: (phase: number) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState(0);
  const cb = useRef(onPhase);
  useEffect(() => {
    cb.current = onPhase;
  });
  useEffect(() => {
    cb.current?.(phase);
  }, [phase]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const pre = el.querySelector<SVGPathElement>(".pre");
    const full = el.querySelector<SVGPathElement>(".full");
    const dotA = el.querySelector<SVGCircleElement>(".dot.a");
    const dotB = el.querySelector<SVGCircleElement>(".dot.b");
    if (!pre || !full || !dotA || !dotB) return;
    const lenPre = pre.getTotalLength();
    const lenFull = full.getTotalLength();
    const f = lenPre / lenFull; // how far along the full path the wick crosses the line

    const paint = (u: number) => {
      const ua = Math.min(1, u / f);
      pre.style.strokeDashoffset = String(1 - ua);
      full.style.strokeDashoffset = String(1 - u);
      const a = pre.getPointAtLength(ua * lenPre);
      const b = full.getPointAtLength(u * lenFull);
      dotA.setAttribute("cx", a.x.toFixed(1));
      dotA.setAttribute("cy", a.y.toFixed(1));
      dotB.setAttribute("cx", b.x.toFixed(1));
      dotB.setAttribute("cy", b.y.toFixed(1));
      setPhase(u < f ? 0 : u < Math.min(1, f + 0.14) ? 1 : u < 1 ? 2 : 3);
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      paint(1);
      return;
    }
    let raf = 0;
    let visible = false;
    let t0 = 0;
    const loop = (now: number) => {
      raf = visible ? requestAnimationFrame(loop) : 0;
      if (!t0) t0 = now;
      const t = ((now - t0) % LOOP) / LOOP;
      paint(Math.min(1, t / DRAW));
      el.style.setProperty("--fade", t > 0.95 ? (1 - (t - 0.95) / 0.05).toFixed(2) : "1");
    };
    paint(0);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !raf) raf = requestAnimationFrame(loop);
    }, { threshold: 0.2 });
    io.observe(el);
    return () => {
      io.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className="lp-wick" ref={root} data-phase={phase} role="img" aria-label="The same price wick liquidates a normal perp, while the Pango position stays open and settles in profit at expiry">
      <div className="lane perp">
        <div className="lane-h">
          <span>Normal perp · 10x</span>
          <span className={`st ${phase >= 1 ? "dead" : ""}`}>{phase >= 1 ? "Liquidated by the wick" : "Open"}</span>
        </div>
        <svg viewBox="0 0 560 170" aria-hidden="true">
          <line className="lvl entry" x1="0" x2="560" y1="62" y2="62" />
          <line className="lvl liq" x1="0" x2="560" y1="128" y2="128" />
          <text className="t" x="8" y="54">Entry</text>
          <text className="t liq" x="8" y="121">Liquidation price</text>
          <path className="ghost" d={REST} />
          <path className="pre" d={PRE} pathLength={1} />
          <circle className="dot a" r="4.5" />
          <g className="mark">
            <circle className="ring" cx="244" cy="128" r="5" />
            <circle cx="244" cy="128" r="5" />
          </g>
          <text className="t note liq" x="232" y="149" textAnchor="end">Closed here</text>
          <text className="t note" x="552" y="118" textAnchor="end">Then price recovers without it</text>
        </svg>
      </div>
      <div className="lane pango">
        <div className="lane-h">
          <span>Pango · 10x</span>
          <span className={`st ${phase >= 3 ? "win" : phase >= 1 ? "held" : ""}`}>{phase >= 3 ? "Settled in profit" : phase >= 1 ? "Still open" : "Open"}</span>
        </div>
        <svg viewBox="0 0 560 170" aria-hidden="true">
          <line className="lvl entry" x1="0" x2="560" y1="62" y2="62" />
          <line className="lvl floor" x1="0" x2="560" y1="128" y2="128" />
          <line className="lvl exp" x1="520" x2="520" y1="8" y2="162" />
          <text className="t" x="8" y="54">Entry</text>
          <text className="t floor" x="8" y="121">Floor</text>
          <text className="t" x="512" y="164" textAnchor="end">Expiry</text>
          <path className="full" d={FULL} pathLength={1} />
          <circle className="dot b" r="4.5" />
          <text className="t note" x="268" y="160">Below the floor: ignored</text>
          <g className="end">
            <circle className="ring" cx="520" cy="30" r="5" />
            <circle cx="520" cy="30" r="5" />
          </g>
          <text className="t note win" x="506" y="22" textAnchor="end">Only this price counts</text>
        </svg>
      </div>
    </div>
  );
}
