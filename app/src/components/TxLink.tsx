import { explorerTx } from "@/lib/chain";

/** "View on Explorer" for a devnet transaction. */
export function TxLink({ sig, children = "View on Solana Explorer ↗" }: { sig?: string; children?: React.ReactNode }) {
  if (!sig) return null;
  return (
    <a href={explorerTx(sig)} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
      {children}
    </a>
  );
}
