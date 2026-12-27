import { useEffect, useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * Forces the viewport to the very top (0, 0) instantaneously across
 * desktop browsers, Android Chrome, and iOS Safari / WKWebView.
 */
export function scrollPageToTop() {
  if (typeof window === "undefined") return;

  try {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
  } catch {
    window.scrollTo(0, 0);
  }

  if (document.scrollingElement) {
    document.scrollingElement.scrollTop = 0;
    document.scrollingElement.scrollLeft = 0;
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

export default function ScrollToTop() {
  const { pathname, search, hash, key } = useLocation();

  // Disable native browser scroll restoration so SPA navigations always open at top
  useEffect(() => {
    if (typeof window !== "undefined" && "scrollRestoration" in window.history) {
      const previous = window.history.scrollRestoration;
      window.history.scrollRestoration = "manual";
      return () => {
        window.history.scrollRestoration = previous;
      };
    }
  }, []);

  useLayoutEffect(() => {
    // If navigating to an explicit in-page hash anchor, scroll to that target
    if (hash) {
      const targetId = hash.replace(/^#/, "");
      const target = document.getElementById(targetId);
      if (target) {
        target.scrollIntoView({ behavior: "auto", block: "start" });
        return;
      }
    }

    // 1. Synchronous pre-paint reset
    scrollPageToTop();

    // 2. Post-paint & iOS WebKit settling reset (cancelled immediately if user scrolls)
    let userInteracted = false;
    const markUserInteracted = () => {
      userInteracted = true;
    };

    window.addEventListener("touchstart", markUserInteracted, { passive: true, once: true });
    window.addEventListener("wheel", markUserInteracted, { passive: true, once: true });
    window.addEventListener("keydown", markUserInteracted, { passive: true, once: true });

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      if (!userInteracted) scrollPageToTop();
      raf2 = window.requestAnimationFrame(() => {
        if (!userInteracted) scrollPageToTop();
      });
    });

    const settleTimer = window.setTimeout(() => {
      if (!userInteracted) scrollPageToTop();
    }, 80);

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(settleTimer);
      window.removeEventListener("touchstart", markUserInteracted);
      window.removeEventListener("wheel", markUserInteracted);
      window.removeEventListener("keydown", markUserInteracted);
    };
  }, [pathname, search, hash, key]);

  return null;
}
