"use client";

import Image from "next/image";
import { HeaderDisclosure } from "./HeaderDisclosure";

export function NetworkSelect() {
  return (
    <HeaderDisclosure
      label="Solana network: Devnet"
      trigger={
        <>
          <Image src="/solana.svg" width={16} height={16} alt="" unoptimized />
          <span>Devnet</span>
        </>
      }
    >
      <p className="header-disclosure-heading">Solana network</p>
      <div className="header-option">
        <span>Devnet</span>
        <span className="header-option-active">Active</span>
      </div>
      <div className="header-option header-option-disabled" aria-disabled="true">
        <span>Mainnet</span>
        <span className="header-option-badge">Coming soon</span>
      </div>
    </HeaderDisclosure>
  );
}
