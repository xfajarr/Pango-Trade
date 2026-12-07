"use client";

import { useEffect, useRef, useState } from "react";

const STEPS = [
  { title: "Pick a side", body: "Long if you think SOL or BTC goes up. Short if you think it goes down." },
  { title: "Set leverage and time", body: "Up to 50x on a 15m round, 10x on a full day. Shorter rounds allow more." },
  { title: "Settle at expiry", body: "Your payout follows the price between your floor and your cap. Or close early at fair value." },
];
const N = STEPS.length;
const TICKS = Array.from({ length: 22 });
// silk-like strands behind the cards: one ribbon of near-parallel curves. Every control point
// shifts down with k by a slightly different amount, so the ribbon twists but never pinches.
const STRANDS = Array.from({ length: 18 }, (_, k) => {
  const y = (base: number, m: number) => (base + k * m).toFixed(1);
  return `M-40 ${y(96, 9)} C 240 ${y(8, 12)}, 430 ${y(236, 6)}, 690 ${y(150, 9)} S 1010 ${y(40, 13)}, 1240 ${y(180, 7)}`;
});

function SideCard() {
  return (
    <>
      <div className="c-top"><span>SOL/USD</span><span className="tag">Step 1</span></div>
      <div className="c-side"><span className="on">↑ Long</span><span>↓ Short</span></div>
      <div className="c-row"><span>You think it goes</span><b className="up">Up</b></div>
    </>
  );
}

function LevCard() {
  return (
    <>
      <div className="c-top"><span>Leverage</span><span className="tag">Step 2</span></div>
      <div className="c-lev">
        <div className="ticks" aria-hidden="true">{TICKS.map((_, i) => <i key={i} className={i < 11 ? "on" : ""} />)}</div>
        <b className="num">25x</b>
      </div>
      <div className="c-chips num"><span>15m</span><span className="on">1h</span><span>4h</span><span>1d</span></div>
    </>
  );
}

function PayCard() {
  return (
    <>
      <div className="c-top"><span>At expiry</span><span className="tag">Step 3</span></div>
      <svg className="c-pay" viewBox="0 0 240 70" aria-hidden="true">
        <line x1="8" x2="232" y1="58" y2="58" className="ax" />
        <path d="M8 58 H70 L170 14 H232" />
        <circle cx="70" cy="58" r="3.5" /><circle cx="170" cy="14" r="3.5" />
        <text x="70" y="50" textAnchor="middle">Floor</text><text x="170" y="32" textAnchor="middle">Cap</text>
      </svg>
      <div className="c-row"><span>Max loss</span><b className="num">$100.00</b></div>
      <div className="c-row"><span>Max profit</span><b className="num up">+$298.39</b></div>
    </>
  );
}

const CARDS = [SideCard, LevCard, PayCard];

/**
 * "How a trade works", pinned while you scroll through it: the section sticks to the viewport and
 * scrolling moves through the three steps. The deck brings the matching card forward and the line
 * under each step fills with your scroll. Clicking a step scrolls to it. `children` is the section
 * heading, kept inside the pinned area so it stays on screen.
 */
export function Steps({ children }: { children?: React.ReactNode }) {
  const [active, setActive] = useState(0);
  const pin = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = pin.current;
    if (!el) return;
    let raf = 0;
    const tick = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const span = r.height - window.innerHeight;
      const p = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
      const f = Math.min(N - 0.001, p * N);
      const a = Math.floor(f);
      setActive(a);
      el.style.setProperty("--sp", (f - a).toFixed(3)); // progress inside the active step
      el.style.setProperty("--pp", p.toFixed(3)); // progress through the whole section
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    tick();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const go = (i: number) => {
    const el = pin.current;
    if (!el) return;
    const span = el.offsetHeight - window.innerHeight;
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + span * ((i + 0.2) / N), behavior: "smooth" });
  };

  return (
    <div className="lp-pin" ref={pin}>
      <div className="lp-pin-in lp-wrap">
        {children}
        <div className="lp-flow">
          <div className="lp-stage" data-reveal>
            <svg className="lp-strands" viewBox="0 0 1200 380" preserveAspectRatio="none" aria-hidden="true">
              {STRANDS.map((d, k) => <path key={k} d={d} style={{ opacity: 0.1 + Math.sin((k / (STRANDS.length - 1)) * Math.PI) * 0.5 }} />)}
            </svg>
            <div className="lp-deck">
              {CARDS.map((Card, i) => (
                <div key={i} className="lp-card" data-slot={(i - active + N) % N} aria-hidden={i !== active}>
                  <Card />
                </div>
              ))}
            </div>
          </div>
          <div className="lp-flow-steps">
            {STEPS.map((s, i) => (
              <button key={s.title} className="lp-fstep" aria-pressed={active === i} data-state={i < active ? "done" : i === active ? "active" : "todo"} onClick={() => go(i)}>
                <span className="k num">[ STEP {i + 1} ]</span>
                <span className="bar"><i /></span>
                <span className="t">{s.title}</span>
                <span className="d">{s.body}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
