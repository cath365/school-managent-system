"use client";
import { useEffect, useState } from "react";

/** A ready message with a link, which can be changed, then sent on WhatsApp, shared or copied. */
export function ShareBox({ text, label, words }: { text: string; label: string; words: { whatsapp: string; share: string; copy: string; copied: string; failed: string } }) {
  const [msg, setMsg] = useState(text); const [done, setDone] = useState<"" | "copied" | "failed">(""); const [native, setNative] = useState(false);
  useEffect(() => setNative(typeof navigator.share === "function"), []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(msg); setDone("copied"); }
    catch { // older phones: select the text so it can be copied by hand
      const box = document.getElementById("share-text") as HTMLTextAreaElement | null; box?.select(); setDone(document.execCommand?.("copy") ? "copied" : "failed");
    }
  };
  return <div className="stack-s">
    <label className="label" htmlFor="share-text">{label}</label>
    <textarea id="share-text" rows={7} value={msg} onChange={(e) => { setMsg(e.target.value); setDone(""); }} style={{ width: "100%" }} />
    <div className="row">
      <a className="btn primary" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer">{words.whatsapp}</a>
      {native && <button type="button" className="btn" onClick={() => void navigator.share({ text: msg }).catch(() => {})}>{words.share}</button>}
      <button type="button" className="btn" onClick={() => void copy()}>{words.copy}</button>
      {done && <span className={`small ${done === "copied" ? "" : "bad"}`} role="status">{done === "copied" ? words.copied : words.failed}</span>}
    </div>
  </div>;
}
