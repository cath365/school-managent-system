"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FormState } from "@/lib/core";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;
type Words = { cameraNeeded: string; cameraBlocked: string; cameraOff: string; tryAgain: string; cameraOn: string; noCameraHere: string };
const send = (act: Action, data: Record<string, string | Blob>) => { const f = new FormData(); for (const [k, v] of Object.entries(data)) f.append(k, v); return act(null, f).catch(() => null); };
const store = { get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* private window */ } } };

/**
 * Watches an exam while it is written: notes each time the student leaves the page and for how
 * long, keeps typed answers in this browser in case the page reloads, and, when the exam uses the
 * camera, keeps it on (hiding the questions while it is off) and sends a small photo now and then.
 */
export function ExamWatch({ quiz, draftKey, camera, every, words, photo, event, children }: { quiz: string; draftKey: string; camera: boolean; every: number; words: Words; photo: Action; event: Action; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null); const video = useRef<HTMLVideoElement>(null); const stream = useRef<MediaStream | null>(null);
  const [cam, setCam] = useState<"asking" | "on" | "blocked" | "off" | "none">(camera ? "asking" : "none");
  const offSince = useRef<number | null>(null); const awayKey = `exam-away-${quiz}`;

  const snap = (reason: "start" | "timer" | "back") => {
    const v = video.current; if (!v || !stream.current || v.readyState < 2 || !v.videoWidth) return;
    const w = 320, h = Math.round((v.videoHeight / v.videoWidth) * w) || 240; const c = document.createElement("canvas"); c.width = w; c.height = h;
    c.getContext("2d")?.drawImage(v, 0, 0, w, h);
    c.toBlob((b) => { if (b) void send(photo, { quiz, reason, photo: new File([b], "photo.jpg", { type: "image/jpeg" }) }); }, "image/jpeg", 0.6);
  };

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) { setCam("blocked"); void send(event, { quiz, kind: "no-camera" }); return; }
    setCam("asking");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 } }, audio: false });
      stream.current = s; if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); }
      s.getVideoTracks()[0]?.addEventListener("ended", () => { stream.current = null; offSince.current = Date.now(); setCam("off"); });
      if (offSince.current) { void send(event, { quiz, kind: "camera-off", seconds: String((Date.now() - offSince.current) / 1000) }); offSince.current = null; }
      setCam("on"); setTimeout(() => snap("start"), 1500);
    } catch { offSince.current ??= Date.now(); setCam("blocked"); void send(event, { quiz, kind: "no-camera" }); }
  };

  // Opening the exam, leaving it and coming back
  useEffect(() => {
    void send(event, { quiz, kind: "opened" });
    const left = Number(store.get(awayKey)); // the page was closed or reloaded while away
    if (left) { store.set(awayKey, null); void send(event, { quiz, kind: "away", seconds: String((Date.now() - left) / 1000) }); }
    const seen = () => {
      if (document.visibilityState === "hidden") { store.set(awayKey, String(Date.now())); return; }
      const since = Number(store.get(awayKey)); store.set(awayKey, null);
      if (since) { void send(event, { quiz, kind: "away", seconds: String((Date.now() - since) / 1000) }); setTimeout(() => snap("back"), 800); }
    };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
    // runs once, when the exam opens
  }, []);

  // The camera, and a photo every so often while it is on
  useEffect(() => {
    if (!camera) return; void startCamera();
    const i = setInterval(() => snap("timer"), every * 1000);
    return () => { clearInterval(i); stream.current?.getTracks().forEach((t) => t.stop()); };
    // runs once, when the exam opens
  }, []);

  // Typed answers stay in this browser until the exam is handed in, in case the page reloads
  useEffect(() => {
    const root = box.current; if (!root) return; const key = `exam-draft-${draftKey}`;
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, string>;
      for (const [name, value] of Object.entries(saved)) {
        const el = root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(`[name="${CSS.escape(name)}"]`);
        el.forEach((x) => { if (x instanceof HTMLInputElement && x.type === "radio") x.checked = x.value === value; else if (!x.value) x.value = value; });
      }
    } catch { /* nothing saved */ }
    const keep = () => {
      const form = root.querySelector("form"); if (!form) return; const out: Record<string, string> = {};
      for (const [k, v] of new FormData(form)) if (typeof v === "string" && /^[qw]_/.test(k) && v) out[k] = v;
      try { localStorage.setItem(key, JSON.stringify(out)); } catch { /* full or blocked */ }
    };
    const done = () => { try { localStorage.removeItem(key); } catch { /* blocked */ } };
    root.addEventListener("input", keep); root.addEventListener("change", keep); root.addEventListener("submit", done);
    return () => { root.removeEventListener("input", keep); root.removeEventListener("change", keep); root.removeEventListener("submit", done); };
  }, [draftKey]);

  const hide = camera && cam !== "on";
  return <div ref={box}>
    {camera && <div className="exam-cam" data-state={cam} aria-live="polite">
      <video ref={video} muted playsInline autoPlay aria-label={words.cameraOn} />
      {cam === "on" && <span className="small">{words.cameraOn}</span>}
    </div>}
    {hide && cam !== "asking" && <section className="card stack" role="alert"><p className="note bad">{cam === "off" ? words.cameraOff : "getUserMedia" in (navigator.mediaDevices ?? {}) ? words.cameraBlocked : words.noCameraHere}</p><div><button type="button" className="btn primary" onClick={() => void startCamera()}>{words.tryAgain}</button></div></section>}
    {hide && cam === "asking" && <p className="note warn">{words.cameraNeeded}</p>}
    <div style={hide ? { visibility: "hidden" } : undefined} aria-hidden={hide || undefined}>{children}</div>
  </div>;
}

/** Lets a student check the camera works before starting a camera exam. */
export function CameraCheck({ label, works, fails }: { label: string; works: string; fails: string }) {
  const video = useRef<HTMLVideoElement>(null); const [state, setState] = useState<"idle" | "on" | "fail">("idle");
  useEffect(() => () => { (video.current?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop()); }, []);
  const go = async () => {
    try { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false }); if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); } setState("on"); }
    catch { setState("fail"); }
  };
  return <div className="stack-s">
    <div><button type="button" className="btn" onClick={() => void go()}>{label}</button></div>
    <video ref={video} muted playsInline autoPlay style={{ width: 200, borderRadius: 8, display: state === "on" ? "block" : "none", transform: "scaleX(-1)" }} />
    {state === "on" && <p className="note good">{works}</p>}{state === "fail" && <p className="note bad">{fails}</p>}
  </div>;
}
