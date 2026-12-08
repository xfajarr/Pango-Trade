"use client";

import Image from "next/image";
import { useMarket } from "@/state/market";
import type { Asset } from "@/lib/pricing";

/** Real token logo from CoinGecko; a neutral disc while it loads. */
export function TokenLogo({ asset, src, size = 24, alt }: { asset?: Asset; src?: string; size?: number; alt?: string }) {
  const { coin } = useMarket();
  const url = src ?? (asset ? coin(asset === "SIM" ? "SOL" : asset)?.image : undefined);
  if (!url) return <span className="token" style={{ width: size, height: size }} aria-hidden="true" />;
  return <Image className="token" src={url} alt={alt ?? asset ?? ""} width={size} height={size} />;
}
