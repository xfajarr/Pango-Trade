"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import type { SolanaSignInInput } from "@solana/wallet-standard-features";
import { createSignInMessage } from "@solana/wallet-standard-util";
import { useWalletSelection } from "@/components/WalletConnectModal";
import { useToast } from "@/components/Toasts";

type User = { id: string; walletAddress: string; createdAt: string; lastLoginAt: string };
type WalletAction = "challenge" | "signature" | "verify" | "signOut" | "disconnect";
type Challenge = { challengeId: string; input: SolanaSignInInput & { domain: string; address: string } };

async function authRequest(path: string, init?: RequestInit) {
  return fetch(`/api/auth/${path}`, { ...init, cache: "no-store", credentials: "same-origin" });
}

async function readJson<T>(response: Response, fallback: string): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    throw new Error(typeof body?.error === "string" ? body.error : fallback);
  }
  return body as T;
}

function postJson(body: object): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

function base64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes));
}

export function useWalletSession() {
  const { wallet, connected, publicKey, signIn: walletSignIn, signMessage, disconnect: walletDisconnect } = useWallet();
  const toast = useToast();
  const selection = useWalletSelection();
  const selectedWallet = selection?.selectedWallet;
  const consumeSelection = selection?.consumeSelection;
  const address = publicKey?.toBase58() ?? null;
  const currentAddress = useRef(address);
  const [sessionUser, setSessionUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [action, setAction] = useState<WalletAction | null>(null);
  const pending = action !== null;
  const [restoreError, setRestoreError] = useState(false);
  const [authOff, setAuthOff] = useState(false);
  const signedIn = sessionUser !== null && sessionUser.walletAddress === address;
  useLayoutEffect(() => { currentAddress.current = address; }, [address]);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await authRequest("me", { signal: controller.signal });
        if (res.status === 401) return;
        if (res.status === 503) {
          if (!controller.signal.aborted) setAuthOff(true);
          return;
        }
        const { user } = await readJson<{ user: User }>(res, "Could not restore your session.");
        if (!controller.signal.aborted) setSessionUser(user);
      } catch {
        if (!controller.signal.aborted) setRestoreError(true);
      } finally {
        if (!controller.signal.aborted) setChecking(false);
      }
    })();
    return () => controller.abort();
  }, []);

  const signIn = useCallback(async () => {
    if (!address || checking || pending || signedIn || authOff) return;
    const sign = walletSignIn
      ? async (input: Challenge["input"]) => {
          const proof = await walletSignIn(input);
          if (proof.account.address !== address) throw new Error("The signed wallet does not match the connected wallet.");
          return proof;
        }
      : signMessage &&
        (async (input: Challenge["input"]) => {
          const signedMessage = createSignInMessage(input);
          return { signedMessage, signature: await signMessage(signedMessage) };
        });
    if (!sign) throw new Error("This wallet does not support signing messages.");
    setAction("challenge");
    try {
      const { challengeId, input } = await readJson<Challenge>(await authRequest("challenge", postJson({ walletAddress: address })), "Could not start sign-in.");
      if (input.address !== address || currentAddress.current !== address) throw new Error("Wallet changed. Try signing in again.");
      setAction("signature");
      const { signedMessage, signature } = await sign(input);
      if (currentAddress.current !== address) throw new Error("Wallet changed. Try signing in again.");
      setAction("verify");
      const { user } = await readJson<{ user: User }>(await authRequest("verify", postJson({
        challengeId, walletAddress: address, signedMessage: base64(signedMessage), signature: base64(signature),
      })), "Could not verify your signature.");
      setSessionUser(user);
      setRestoreError(false);
    } finally {
      setAction(null);
    }
  }, [address, checking, pending, signedIn, authOff, walletSignIn, signMessage]);

  useEffect(() => {
    if (!consumeSelection || !connected || !publicKey || !wallet || checking || pending) return;
    if (selectedWallet !== wallet.adapter.name || !wallet.adapter.publicKey?.equals(publicKey)) return;
    // Consume the deliberate picker selection before the async prompt so a re-render can't repeat it.
    if (!consumeSelection(wallet.adapter.name) || signedIn || restoreError || authOff) return;
    void signIn().catch((error: unknown) => toast(
      "Could not sign in",
      error instanceof Error ? error.message : "Open the wallet menu to try again.",
      "down",
    ));
  }, [authOff, checking, connected, consumeSelection, pending, publicKey, restoreError, selectedWallet, signIn, signedIn, toast, wallet]);

  async function endSession(disconnectWallet: boolean) {
    if (checking || pending) return;
    if (authOff) {
      if (disconnectWallet) await walletDisconnect();
      return;
    }
    setAction("signOut");
    try {
      const res = await authRequest("logout", { method: "POST" });
      if (!res.ok) await readJson(res, "Could not sign out. Try again.");
      if (res.status !== 204) throw new Error("Could not sign out. Try again.");
      setSessionUser(null);
      setRestoreError(false);
      if (disconnectWallet) {
        setAction("disconnect");
        await walletDisconnect();
      }
    } finally {
      setAction(null);
    }
  }

  return {
    signedIn,
    hasSession: !!sessionUser,
    checking, pending, action, restoreError, authOff, signIn,
    signOut: () => endSession(false),
    disconnect: () => endSession(true),
  };
}
