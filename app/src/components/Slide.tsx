"use client";

import { useLayoutEffect, useRef } from "react";

const ACTIVE = ':scope > [aria-pressed="true"], :scope > [aria-current="page"], :scope > [aria-selected="true"]';

/**
 * Segmented control / tab group with a background indicator that slides to the active child
 * (aria-pressed, aria-current or aria-selected). Children keep their own markup and handlers.
 */
export function Slide({ as = "div", className = "", children, ...rest }: { as?: "div" | "nav"; className?: string; children: React.ReactNode } & React.HTMLAttributes<HTMLElement>) {
  const box = useRef<HTMLElement>(null);
  const ind = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    const pill = ind.current;
    if (!el || !pill) return;
    let first = true;
    const update = () => {
      const a = el.querySelector<HTMLElement>(ACTIVE);
      if (!a) {
        pill.style.opacity = "0";
        return;
      }
      // no animation on first paint, only on changes
      if (first) pill.style.transition = "none";
      pill.style.opacity = "1";
      pill.style.width = `${a.offsetWidth}px`;
      pill.style.height = `${a.offsetHeight}px`;
      pill.style.transform = `translate(${a.offsetLeft}px, ${a.offsetTop}px)`;
      pill.dataset.tone = a.classList.contains("l") ? "up" : a.classList.contains("s") ? "down" : "";
      if (first) {
        void pill.offsetWidth;
        pill.style.transition = "";
        first = false;
      }
    };
    update();
    const mo = new MutationObserver(update);
    mo.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-pressed", "aria-current", "aria-selected"] });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      mo.disconnect();
      ro.disconnect();
    };
  }, []);

  const Tag = as;
  return (
    <Tag ref={box as React.RefObject<HTMLDivElement>} className={`${className} slide`} {...rest}>
      <span ref={ind} className="slide-ind" aria-hidden="true" />
      {children}
    </Tag>
  );
}
