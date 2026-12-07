"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

/**
 * The real trading terminal, shown live under the hero. It starts as a smaller, rounded preview
 * peeking over the bottom of the first screen; as the page scrolls it grows into a large frame
 * under the nav (never the full viewport), holds there for a moment, then scrolls away.
 *
 * `--tp` (0..1) is the growth progress; the sizes live in CSS. The frame is one link to /perps; the iframe itself takes no pointer input, so scrolling over it
 * keeps scrolling the page.
 */
export function TerminalPeek() {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let raf = 0;
    const tick = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const top = r.top + window.scrollY; // scroll distance until the section reaches the top
      const p = Math.min(1, Math.max(0, window.scrollY / (top + vh * 0.1)));
      el.style.setProperty("--tp", p.toFixed(4));
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    tick();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <section className="lp-term" ref={root} aria-label="The trading terminal">
      <div className="lp-term-pin">
        <Link href="/perps" className="lp-term-frame" aria-label="Open the trading terminal">
          <iframe src="/perps" title="Turbo trading terminal preview" tabIndex={-1} aria-hidden="true" />
          {/* a lit segment that travels round the frame's edge, plus its soft halo */}
          <span className="lp-term-beam soft" aria-hidden="true" />
          <span className="lp-term-beam" aria-hidden="true" />
          <span className="lp-term-open">Open the terminal →</span>
        </Link>
      </div>
    </section>
  );
}
