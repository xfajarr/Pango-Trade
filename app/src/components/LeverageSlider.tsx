"use client";

// Ported from sportsbook-prototype's AmountSlider: a tick track with a glass lens thumb.
// The lens renders the same ticks again, magnified and softened around the thumb's centre,
// so the glass appears to bend what is behind it.

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

const TICKS = 26;
// Half the thumb's width: the thumb travels inside the track instead of hanging off either end.
const INSET = 18;

export function LeverageSlider({ value, min = 2, max = 10, onChange, id = "lev" }: { value: number; min?: number; max?: number; onChange: (v: number) => void; id?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  // continuous position while dragging; null = rest at the snapped value
  const [dragFrac, setDragFrac] = useState<number | null>(null);
  const [w, setW] = useState(0);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const snapped = Math.min(1, Math.max(0, (value - min) / (max - min)));
  const f = dragFrac ?? snapped;

  const fromPointer = (e: PointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - r.left - INSET) / (r.width - INSET * 2)));
    setDragFrac(frac);
    const v = Math.round(min + frac * (max - min));
    if (v !== value) onChange(v);
  };

  const release = () => {
    setDragging(false);
    setDragFrac(null); // glides to the snapped value via the CSS transition
  };

  function onKey(e: KeyboardEvent) {
    const step: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 2, PageDown: -2 };
    if (e.key in step) { e.preventDefault(); onChange(Math.min(max, Math.max(min, value + step[e.key]))); }
    if (e.key === "Home") { e.preventDefault(); onChange(min); }
    if (e.key === "End") { e.preventDefault(); onChange(max); }
  }

  const x = INSET + (w - INSET * 2) * f;
  const ticks = Array.from({ length: TICKS }, (_, i) => (
    <span key={i} className={`lev-tick${(i + 0.5) / TICKS <= f ? " is-on" : ""}`} />
  ));

  return (
    <div className="lev">
      <div
        ref={track}
        id={id}
        className={`lev-track${dragging ? " is-dragging" : ""}`}
        role="slider"
        tabIndex={0}
        aria-label="Leverage"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${value}x leverage`}
        onKeyDown={onKey}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          fromPointer(e);
        }}
        onPointerMove={(e) => dragging && fromPointer(e)}
        onPointerUp={release}
        onPointerCancel={release}
      >
        {ticks}
        <span className="lev-thumb" style={{ left: `calc(${INSET}px + (100% - ${INSET * 2}px) * ${f})` }} aria-hidden="true">
          {w > 0 && (
            <span className="lev-lens">
              <span className="lev-lens-inner" style={{ width: w, left: INSET - x, transformOrigin: `${x}px 50%` }}>{ticks}</span>
            </span>
          )}
          <i />
        </span>
      </div>
      <span className="lev-val num">{value}x</span>
    </div>
  );
}

export function ArrowIcon({ dir }: { dir: "up" | "down" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" style={dir === "down" ? { transform: "rotate(180deg)" } : undefined}>
      <path d="M8 1.5 14.5 8.2H10.4V14.5H5.6V8.2H1.5Z" fill="currentColor" />
    </svg>
  );
}
