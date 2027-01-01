"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

/** Counts a visit to a public page. Sends only the page and where the visitor came from; nothing is stored in the browser but one flag for this tab. */
export function Visit() {
  const path = usePathname();
  useEffect(() => {
    if (!/^\/($|fr$|sw$|zambia$|signup$|login$|privacy$|terms$|news(\/|$)|s\/)/.test(path)) return;
    let first = false; try { first = !sessionStorage.getItem("visited"); sessionStorage.setItem("visited", "1"); } catch { /* private window */ }
    const body = JSON.stringify({ path, ref: first ? document.referrer : "", first });
    try { if (navigator.sendBeacon?.("/visit", new Blob([body], { type: "application/json" }))) return; } catch { /* send it the usual way */ }
    fetch("/visit", { method: "POST", body, keepalive: true }).catch(() => {});
  }, [path]);
  return null;
}
