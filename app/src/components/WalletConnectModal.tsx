"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import type { WalletName } from "@solana/wallet-adapter-base";
import { useWallet, WalletContext } from "@solana/wallet-adapter-react";
import { WalletModal, WalletModalContext } from "@solana/wallet-adapter-react-ui";

const WalletSelectionContext = createContext<{
  selectedWallet: WalletName | null;
  consumeSelection: (name: WalletName) => boolean;
} | null>(null);

export function WalletConnectModalProvider({ children }: { children: ReactNode }) {
  const wallet = useWallet();
  const [visible, setVisible] = useState(false);
  const [selectedWallet, setSelectedWallet] = useState<WalletName | null>(null);
  const pendingSelection = useRef<WalletName | null>(null);

  const clearSelection = useCallback(() => {
    pendingSelection.current = null;
    setSelectedWallet(null);
  }, []);

  const setModalVisible = useCallback(
    (open: boolean) => {
      if (open) clearSelection();
      setVisible(open);
    },
    [clearSelection],
  );

  function select(name: WalletName | null) {
    pendingSelection.current = name;
    setSelectedWallet(name);
    wallet.select(name);
  }

  const consumeSelection = useCallback(
    (name: WalletName) => {
      if (pendingSelection.current !== name) return false;
      clearSelection();
      return true;
    },
    [clearSelection],
  );

  return (
    <WalletModalContext.Provider value={{ visible, setVisible: setModalVisible }}>
      <WalletSelectionContext.Provider value={{ selectedWallet, consumeSelection }}>
        {children}
      </WalletSelectionContext.Provider>
      {visible && (
        <WalletContext.Provider value={{ ...wallet, select }}>
          <WalletModal />
        </WalletContext.Provider>
      )}
    </WalletModalContext.Provider>
  );
}

export function useWalletSelection() {
  return useContext(WalletSelectionContext);
}
