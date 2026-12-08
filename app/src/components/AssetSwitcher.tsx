"use client";

import { useEffect, useRef, useState } from "react";
import { useMarket } from "@/state/market";
import { assetLabel, pct, px } from "@/lib/format";
import type { Asset } from "@/lib/pricing";
import { TokenLogo } from "./TokenLogo";
import { Skel } from "./Skel";

const ASSETS: { a: Asset; name: string }[] = [
  { a: "SOL", name: "Solana" },
  { a: "BTC", name: "Bitcoin" },
  { a: "ETH", name: "Ethereum" },
  { a: "SIM", name: "Scenario price · 2m rounds" },
];

export function AssetSwitcher({ value, onChange }: { value: Asset; onChange: (a: Asset) => void }) {
  const { assets, coin } = useMarket();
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
    <div className="switch-wrap" ref={wrap}>
      <button className="asset-switch" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <TokenLogo asset={value} size={26} />
        {value === "SIM" ? "SOL · Scenario" : `${value}/USD`}
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="m3.5 5.25 3.5 3.5 3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <div className="menu asset-menu" role="listbox" aria-label="Choose market">
          {ASSETS.map(({ a, name }) => {
            const s = assets[a];
            const ch = coin(a)?.change24h ?? 0;
            return (
              <button key={a} role="option" aria-selected={a === value} onClick={() => { onChange(a); setOpen(false); }}>
                <TokenLogo asset={a} size={28} />
                <span className="nm"><b>{a === "SIM" ? assetLabel(a) : `${a}-PERP`}</b><small>{name}</small></span>
                <span className="px num">{s.ready ? px(a, s.price) : <Skel />}<small className={ch >= 0 ? "up" : "down"}>{pct(ch, 2)}</small></span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
