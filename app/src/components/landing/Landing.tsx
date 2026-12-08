"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DotGlow } from "@/components/DotGlow";
import { TokenLogo } from "@/components/TokenLogo";
import { useMarket } from "@/state/market";
import { pct } from "@/lib/format";
import { Rise, useLandingMotion } from "./motion";
import { StatGrid } from "./StatGrid";
import { Steps } from "./Steps";
import { TerminalPeek } from "./TerminalPeek";
import { WickDemo } from "./WickDemo";

// the wick story in three beats; each lights up when the chart reaches it (see WickDemo phases)
const BEATS = [
  { t: "The wick hits", d: "A normal 10x perp is liquidated on the spot, even though price turns right back." },
  { t: "Pango ignores it", d: "There's no margin to call, so nothing can close your trade early." },
  { t: "Expiry decides", d: "Only the price at the end of your round counts. The most you can lose is what you put in." },
];

/** One slow row of coin pills. Pauses under the pointer. */
function Tape() {
  const { coins } = useMarket();
  if (!coins.length) return <div className="lp-tape" />;
  const row = (dup: boolean) =>
    coins.map((c) => (
      <span className="lp-coin" key={(dup ? "b" : "a") + c.id} aria-hidden={dup || undefined}>
        <TokenLogo src={c.image} size={24} alt={dup ? "" : c.name} />
        <b>{c.symbol.toUpperCase()}</b>
        <span className="num">${c.price >= 1 ? c.price.toLocaleString("en-US", { maximumFractionDigits: 2 }) : c.price.toPrecision(3)}</span>
        <span className={`num chg ${c.change24h < 0 ? "down" : "up"}`}>{pct(c.change24h, 2)}</span>
      </span>
    ));
  return (
    <div className="lp-tape" aria-label="Market prices">
      <div className="lp-tape-track">{row(false)}{row(true)}</div>
    </div>
  );
}

/** Full-width bar at the top of the page; once you scroll it gathers into one floating frame. */
function Nav() {
  const [framed, setFramed] = useState(false);
  useEffect(() => {
    const on = () => setFramed(window.scrollY > 40);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className={`lp-nav${framed ? " framed" : ""}`}>
      <div className="lp-nav-in">
        <Link href="/" className="lp-brand">pango</Link>
        <nav className="lp-links" aria-label="Sections">
          <a href="#how">How it works</a>
          <a href="#steps">Trade</a>
          <a href="#fade">Fade</a>
          <Link href="/leaderboard">Leaderboard</Link>
        </nav>
        <Link href="/perps" className="lp-btn ghost sm">Launch app</Link>
      </div>
    </header>
  );
}

function HowItWorks() {
  const [phase, setPhase] = useState(0);
  return (
    <section id="how" className="lp-how lp-wrap">
      <div className="lp-how-art" data-parallax="0.07">
        <div data-reveal><WickDemo onPhase={setPhase} /></div>
      </div>
      <div className="lp-how-copy" data-parallax="-0.04">
        <span className="lp-pill" data-reveal>How it works</span>
        <Rise lines={["Same wick.", "Two outcomes."]} />
        <ol className="lp-beats" data-reveal>
          {BEATS.map((b, i) => (
            <li key={b.t} className={phase >= i + 1 ? "on" : ""} aria-current={phase === i + 1 ? "step" : undefined}>
              <span className="n num">{i + 1}</span>
              <div><b>{b.t}</b><p>{b.d}</p></div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function Landing() {
  useLandingMotion();
  const hero = useRef<HTMLElement>(null);

  // pointer parallax for the hero chart: --hx / --hy run from -1 to 1 across the section
  useEffect(() => {
    const el = hero.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--hx", (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
      el.style.setProperty("--hy", (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
    };
    el.addEventListener("pointermove", move);
    return () => el.removeEventListener("pointermove", move);
  }, []);

  return (
    <div className="landing" id="top">
      <Nav />

      {/* hero */}
      <section className="lp-hero" ref={hero}>
        <div className="lp-beam" aria-hidden="true" />
        <div className="lp-hero-dots" aria-hidden="true"><DotGlow origin={[0.5, 0.05]} reach={0.42} strength={0.75} /></div>
        <div className="lp-wrap lp-hero-in">
          <span className="lp-eyebrow lp-rise" style={{ animationDelay: "0.05s" }}><i />Perps that settle like predictions · Solana devnet</span>
          <Rise as="h1" className="lp-h1" delay={150} step={90} lines={["Wicks can't easily", { t: "liquidate you.", c: "accent" }]} />
          <p className="lp-sub lp-rise" style={{ animationDelay: "0.55s" }}>
            Long or short SOL, BTC and ETH with up to 50x. Your floor is only checked at expiry, so a wick can&apos;t take you out.
            Profit is capped at ~3x your stake, and the stake can still go to $0.
          </p>
          <div className="lp-ctas lp-rise" style={{ animationDelay: "0.68s" }}>
            <Link href="/perps" className="lp-btn primary">Start trading</Link>
            <Link href="/demo" className="lp-btn ghost">See the demo</Link>
          </div>
        </div>
      </section>

      {/* the live terminal: peeks under the hero, grows to full frame on scroll */}
      <TerminalPeek />

      {/* stats on a brick-wall grid */}
      <section id="stats" className="lp-stats lp-wrap">
        <div className="lp-head center" data-parallax="0.06">
          <Rise lines={["One price decides", "your trade:", { t: "the one at expiry.", c: "dim" }]} />
          <p data-reveal>Every position is a fully collateralized spread. There&apos;s no margin to call, so nothing can close it before the clock runs out.</p>
        </div>
        <div data-reveal>
          <StatGrid />
        </div>
      </section>

      <HowItWorks />

      {/* steps: pinned, advances with scroll */}
      <section id="steps" className="lp-steps">
        <Steps>
          <div className="lp-head center">
            <Rise lines={["Three choices.", "That's the whole trade."]} />
            <p data-reveal>Pick a direction, how hard to lean in, and how long to give it. Keep scrolling.</p>
          </div>
        </Steps>
      </section>

      {/* fade */}
      <section id="fade" className="lp-fade lp-wrap">
        <div className="lp-fade-copy" data-parallax="-0.04">
          <span className="lp-pill" data-reveal>Fade</span>
          <Rise lines={["Think they're wrong?", "Take the other side."]} />
          <p data-reveal>Every open trade can be faded peer to peer. You step into the vault&apos;s side at today&apos;s fair price, lock the rest of their upside, and keep their stake if the price ends past your line.</p>
          <ul className="lp-checks" data-reveal>
            <li>Priced live, so you never buy a stale trade</li>
            <li>Take part of a position or all of it</li>
            <li>Whatever nobody takes stays with the vault</li>
          </ul>
          <Link href="/fade" className="lp-btn line" data-reveal>Open Fade →</Link>
        </div>
        <div className="lp-fade-art" data-parallax="0.08">
          <div className="lp-book" data-reveal>
            <div className="lp-book-h"><span>Trades you can fade</span><span className="dim">Example</span></div>
            {[
              { w: "4R7N…53WP", side: "Short", lev: "20x", a: "SOL", line: "Above $57.20", win: "$154.61" },
              { w: "YHtM…w94u", side: "Long", lev: "15x", a: "SOL", line: "Below $55.84", win: "$1,193.84" },
              { w: "wHj9…ktz1", side: "Long", lev: "2x", a: "BTC", line: "Below $44,415", win: "$418.68" },
            ].map((r, i) => (
              <div className="lp-book-row" key={r.w} style={{ transitionDelay: `${0.1 + i * 0.08}s` }}>
                <span className="num who">{r.w}</span>
                <span className={`chip ${r.side === "Long" ? "up" : "down"}`}>{r.side} {r.a} {r.lev}</span>
                <span className="num line">{r.line}</span>
                <span className="num win">{r.win}</span>
                <span className="fbtn">Fade</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* live prices */}
      <section className="lp-tape-wrap">
        <Tape />
      </section>

      {/* footer: giant faint wordmark, one rounded card sitting over its lower half */}
      <footer className="lp-foot">
        <div className="lp-foot-word" aria-hidden="true">
          <span data-parallax="0.1" data-parallax-always>pango</span>
        </div>
        <div className="lp-foot-card">
          <div className="lp-foot-top">
            <div className="lp-foot-lead">
              <Link href="/" className="lp-brand">pango</Link>
              <h2>Trade the move, not the wick.</h2>
              <p>Leverage on SOL, BTC and ETH that can&apos;t be liquidated before expiry. Your floor is only checked at expiry: end below it and the stake is worth $0. Profit is capped at ~3x.</p>
              <div className="lp-foot-cta">
                <Link href="/perps" className="lp-btn primary">Start trading</Link>
                <Link href="/demo" className="lp-btn ghost">See the demo</Link>
                <span className="lp-status"><i />Live on devnet</span>
              </div>
            </div>
            <nav className="lp-foot-cols" aria-label="Footer">
              <div>
                <h4>Trade</h4>
                <Link href="/perps">Perps</Link>
                <Link href="/fade">Fade</Link>
                <Link href="/demo">Demo</Link>
              </div>
              <div>
                <h4>Track</h4>
                <Link href="/leaderboard">Leaderboard</Link>
                <Link href="/portfolio">Portfolio</Link>
              </div>
              <div>
                <h4>Learn</h4>
                <a href="#how">How it works</a>
                <a href="#steps">A trade in three steps</a>
                <a href="#fade">Fading a trade</a>
              </div>
            </nav>
          </div>
          <div className="lp-foot-bar">
            <span className="legal">
              <span className="num">© 2026 Pango</span>
              <span>Devnet beta with paper balances. Nothing here is financial advice.</span>
            </span>
            <a href="#top">Back to top ↑</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
