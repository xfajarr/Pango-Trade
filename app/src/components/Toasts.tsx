"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

type Kind = "acc" | "up" | "down";

/** Receipt layout for money events: small label, one big number, two details underneath. */
export interface Receipt {
  label: string;
  value: string;
  pct?: string;
  left: string;
  right: string;
}

interface Toast {
  id: number;
  title: React.ReactNode;
  body?: React.ReactNode;
  kind: Kind;
  receipt?: Receipt;
}

type Push = (title: React.ReactNode, body?: React.ReactNode, kind?: Kind, receipt?: Receipt) => void;

const DURATION = 4500;
const Ctx = createContext<Push>(() => {});

const Close = ({ onClick }: { onClick: () => void }) => (
  <button className="toast-x" onClick={onClick} aria-label="Dismiss">
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
  </button>
);

/** One toast: counts down with a bar, pauses while hovered, fades out before it leaves. */
function ToastItem({ t, onDone }: { t: Toast; onDone: (id: number) => void }) {
  const [leaving, setLeaving] = useState(false);
  const [paused, setPaused] = useState(false);
  const left = useRef(DURATION);
  const started = useRef(0);

  useEffect(() => {
    if (paused || leaving) return;
    started.current = Date.now();
    const id = setTimeout(() => setLeaving(true), left.current);
    return () => {
      clearTimeout(id);
      left.current = Math.max(0, left.current - (Date.now() - started.current));
    };
  }, [paused, leaving]);

  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(() => onDone(t.id), 220);
    return () => clearTimeout(id);
  }, [leaving, onDone, t.id]);

  const r = t.receipt;
  return (
    <div
      className={`toast ${t.kind}${r ? " receipt" : ""}${leaving ? " leaving" : ""}${paused ? " paused" : ""}`}
      role="status"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {r ? (
        <>
          <div className="toast-h"><span>{r.label}</span><Close onClick={() => setLeaving(true)} /></div>
          <div className="toast-big num">{r.value}{r.pct && <small>{r.pct}</small>}</div>
          <div className="toast-meta"><span>{r.left}</span><span className="num">{r.right}</span></div>
        </>
      ) : (
        <>
          <div className="toast-h"><b>{t.title}</b><Close onClick={() => setLeaving(true)} /></div>
          {t.body && <div className="toast-body">{t.body}</div>}
        </>
      )}
      <span className="toast-bar" style={{ animationDuration: `${DURATION}ms` }} aria-hidden="true" />
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback<Push>((title, body, kind = "acc", receipt) => {
    const id = Date.now() + Math.random();
    // newest on top, keep the stack short
    setItems((x) => [{ id, title, body, kind, receipt }, ...x].slice(0, 4));
  }, []);
  const done = useCallback((id: number) => setItems((x) => x.filter((t) => t.id !== id)), []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => <ToastItem key={t.id} t={t} onDone={done} />)}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
