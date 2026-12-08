"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { DOLLAR_LABEL, type Dollar } from "@/state/context";

const DOLLARS: Dollar[] = ["pangoUsd", "circleUsdc"];

export function DollarPicker({ value, onChange }: { value: Dollar; onChange: (d: Dollar) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="dollar-pick" ref={wrap}>
      <button type="button" className="dollar-btn" aria-haspopup="listbox" aria-expanded={open} aria-label="Pay with" onClick={() => setOpen((o) => !o)}>
        <Image src="/usdc.svg" alt="" width={18} height={18} />
        <span>{DOLLAR_LABEL[value]}</span>
        <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="m3.5 5.25 3.5 3.5 3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <div className="menu dollar-menu" role="listbox" aria-label="Pay with">
          {DOLLARS.map((d) => (
            <button key={d} type="button" role="option" aria-selected={d === value} onClick={() => { onChange(d); setOpen(false); }}>
              <Image src="/usdc.svg" alt="" width={18} height={18} />
              <span>{DOLLAR_LABEL[d]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
