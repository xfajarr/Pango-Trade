"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import type { SolanaSignInInput } from "@solana/wallet-standard-features";
import { createSignInMessage } from "@solana/wallet-standard-util";

type User = { id: string; walletAddress: string; createdAt: string; lastLoginAt: string };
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
  const { publicKey, signIn: walletSignIn, signMessage } = useWallet();
  const address = publicKey?.toBase58() ?? null;
  const currentAddress = useRef(address);
  const [sessionUser, setSessionUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [pending, setPending] = useState(false);
  const [restoreError, setRestoreError] = useState(false);
  useLayoutEffect(() => { currentAddress.current = address; }, [address]);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await authRequest("me", { signal: controller.signal });
        if (res.status === 401) return;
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

  async function signIn() {
    if (!address || checking || pending) return;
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
    setPending(true);
    try {
      const { challengeId, input } = await readJson<Challenge>(await authRequest("challenge", postJson({ walletAddress: address })), "Could not start sign-in.");
      if (input.address !== address || currentAddress.current !== address) throw new Error("Wallet changed. Try signing in again.");
      const { signedMessage, signature } = await sign(input);
      if (currentAddress.current !== address) throw new Error("Wallet changed. Try signing in again.");
      const { user } = await readJson<{ user: User }>(await authRequest("verify", postJson({
        challengeId, walletAddress: address, signedMessage: base64(signedMessage), signature: base64(signature),
      })), "Could not verify your signature.");
      setSessionUser(user);
      setRestoreError(false);
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    if (!sessionUser || checking || pending) return;
    setPending(true);
    try {
      const res = await authRequest("logout", { method: "POST" });
      if (!res.ok) await readJson(res, "Could not sign out.");
      if (res.status !== 204) throw new Error("Could not sign out.");
      setSessionUser(null);
      setRestoreError(false);
    } finally {
      setPending(false);
    }
  }

  return {
    signedIn: !!sessionUser && sessionUser.walletAddress === address,
    hasSession: !!sessionUser,
    checking, pending, restoreError, signIn, signOut,
  };
}
