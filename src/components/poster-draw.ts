/* Draws a poster on a canvas, in the browser. Every design is drawn 1080 wide; the words are measured and made smaller until they fit,
   so a long headline or a long list never runs off the picture. Choices and wording are in lib/posters.ts. */
import { POSTER_ICONS, type IconNode, type PosterIcon } from "@/lib/poster-icons";
import type { Lettering, Palette } from "@/lib/posters";

export type PosterPhoto = { img: CanvasImageSource & { naturalWidth: number; naturalHeight: number }; x: number; y: number; zoom: number };
export type PosterInput = {
  layout: string; p: Palette; type: Lettering; w: number; h: number; seed: number; icon: PosterIcon;
  kicker: string; title: string; accent: string; body: string; when: string; where: string; cta: string; contact: string;
  school: string; motto: string; logo: PosterPhoto["img"] | null; showLogo: boolean; photo: PosterPhoto | null;
};
type G = CanvasRenderingContext2D;
type Box = { x: number; y: number; w: number; h: number };

/* ------------------------------------------------------------ colours and small helpers */
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const mix = (a: string, b: string, k: number) => { const x = rgb(a), y = rgb(b); return "#" + x.map((v, i) => Math.round(v * (1 - k) + y[i] * k).toString(16).padStart(2, "0")).join(""); };
const rgba = (h: string, a: number) => { const [r, g, b] = rgb(h); return `rgba(${r},${g},${b},${a})`; };
const light = (h: string) => { const [r, g, b] = rgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
/** The accent colour dark enough to read on paper. */
const onPaper = (h: string) => (light(h) > 0.55 ? mix(h, "#000000", 0.32) : h);
const WHITE = "#ffffff";
function random(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const seedOf = (s: string) => [...s].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 7);
const font = (f: [string, number, boolean?], px: number) => `${f[2] ? "italic " : ""}${f[1]} ${px.toFixed(1)}px "${f[0]}", Georgia, serif`;
const bodyFont = (T: Lettering, px: number, weight?: number) => `${weight ?? T.body[1]} ${px.toFixed(1)}px "${T.body[0]}", Georgia, serif`;

/* ------------------------------------------------------------ icons, from lib/poster-icons.ts */
function icon(g: G, name: PosterIcon, cx: number, cy: number, size: number, color: string, line = 1.8) {
  const nodes: IconNode = POSTER_ICONS[name] ?? POSTER_ICONS.star; const k = size / 24;
  g.save(); g.translate(cx - size / 2, cy - size / 2); g.scale(k, k);
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = line; g.lineCap = "round"; g.lineJoin = "round";
  for (const [tag, a] of nodes) {
    const n = (x: string) => Number(a[x] ?? 0); const p = tag === "path" ? new Path2D(String(a.d)) : new Path2D();
    if (tag === "circle") p.arc(n("cx"), n("cy"), n("r"), 0, Math.PI * 2);
    else if (tag === "ellipse") p.ellipse(n("cx"), n("cy"), n("rx"), n("ry"), 0, 0, Math.PI * 2);
    else if (tag === "rect") p.roundRect(n("x"), n("y"), n("width"), n("height"), n("rx"));
    else if (tag === "line") { p.moveTo(n("x1"), n("y1")); p.lineTo(n("x2"), n("y2")); }
    if (a.fill && a.fill !== "none") g.fill(p);
    g.stroke(p);
  }
  g.restore();
}
function diamond(g: G, x: number, y: number, r: number, color: string) { g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); g.fillStyle = color; g.fill(); }
function sparkle(g: G, x: number, y: number, r: number, color: string) {
  g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4 - Math.PI / 2; const d = i % 2 ? r * 0.22 : r; g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); } g.closePath(); g.fillStyle = color; g.fill();
}

/* ------------------------------------------------------------ words */
function wrap(g: G, text: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.trim().split(/\s+/).filter(Boolean); let line = "";
    for (const w of words) { const next = line ? `${line} ${w}` : w; if (line && g.measureText(next).width > max) { out.push(line); line = w; } else line = next; }
    if (line) out.push(line);
  }
  return out;
}
/** Lines of about the same length, so a headline does not end with one lonely word. */
function balanced(g: G, text: string, max: number): string[] {
  const first = wrap(g, text, max); if (first.length < 2) return first;
  let lo = max * 0.4, hi = max;
  for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (wrap(g, text, mid).length > first.length) lo = mid; else hi = mid; }
  return wrap(g, text, hi);
}
const widest = (g: G, lines: string[]) => Math.max(0, ...lines.map((l) => g.measureText(l).width));
/** Capitals with space between the letters, drawn one by one so every browser shows the same. */
function spacedWidth(g: G, s: string, gap: number) { const c = [...s]; return c.reduce((n, x) => n + g.measureText(x).width, 0) + gap * Math.max(0, c.length - 1); }
function spaced(g: G, s: string, x: number, y: number, gap: number, align: "center" | "left" | "right") {
  const c = [...s]; const total = spacedWidth(g, s, gap); let at = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
  g.textAlign = "left"; for (const ch of c) { g.fillText(ch, at, y); at += g.measureText(ch).width + gap; } return total;
}
/** One line made smaller until it fits. */
function fitLine(g: G, s: string, make: (px: number) => string, px: number, max: number, gap = 0) {
  let size = px; g.font = make(size); while (size > px * 0.45 && (gap ? spacedWidth(g, s, gap * size) : g.measureText(s).width) > max) { size *= 0.94; g.font = make(size); } return size;
}
function initials(name: string) { const w = name.split(/\s+/).filter((x) => x && !/^(of|the|and|de|la|le|ya|wa|&)$/i.test(x)); return (w.length > 1 ? w.slice(0, 3).map((x) => x[0]) : [...(w[0] ?? "S").slice(0, 2)]).join("").toUpperCase(); }

/* ------------------------------------------------------------ pictures */
function cover(g: G, ph: PosterPhoto, r: Box) {
  const { img } = ph; const iw = img.naturalWidth || 1, ih = img.naturalHeight || 1; const k = Math.max(r.w / iw, r.h / ih) * Math.max(1, ph.zoom);
  const w = iw * k, h = ih * k; g.drawImage(img, r.x + (r.w - w) * ph.x, r.y + (r.h - h) * ph.y, w, h);
}
/** Where a design has room for a photo and none is chosen yet: colour, fine lines and the occasion's icon, so it still looks finished. */
function noPhoto(g: G, r: Box, P: Palette, name: PosterIcon) {
  const gr = g.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h); gr.addColorStop(0, mix(P.main, WHITE, 0.12)); gr.addColorStop(1, P.deep); g.fillStyle = gr; g.fillRect(r.x, r.y, r.w, r.h);
  g.strokeStyle = rgba(WHITE, 0.07); g.lineWidth = 3; for (let x = r.x - r.h; x < r.x + r.w; x += 34) { g.beginPath(); g.moveTo(x, r.y + r.h); g.lineTo(x + r.h, r.y); g.stroke(); }
  const s = Math.min(r.w, r.h) * 0.34; const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  g.beginPath(); g.arc(cx, cy, s * 0.95, 0, Math.PI * 2); g.strokeStyle = rgba(P.gold, 0.55); g.lineWidth = 3; g.stroke();
  icon(g, name, cx, cy, s, P.gold, 1.4);
}
function photoIn(g: G, I: PosterInput, clip: Path2D, r: Box) { g.save(); g.clip(clip); if (I.photo) cover(g, I.photo, r); else noPhoto(g, r, I.p, I.icon); g.restore(); }
/** The school's logo, or its initials in a circle. disc: on a white round plate, for dark designs. */
function logo(g: G, I: PosterInput, cx: number, cy: number, size: number, o: { disc?: boolean; ring?: string; plate?: string } = {}) {
  const P = I.p;
  if (o.disc || !I.logo) {
    const r = size / 2; g.save(); g.shadowColor = "rgba(0,0,0,.22)"; g.shadowBlur = size * 0.12; g.shadowOffsetY = size * 0.03;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fillStyle = I.logo ? o.plate ?? WHITE : P.main; g.fill(); g.restore();
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.lineWidth = size * 0.035; g.strokeStyle = o.ring ?? P.gold; g.stroke();
    g.beginPath(); g.arc(cx, cy, r * 0.9, 0, Math.PI * 2); g.lineWidth = size * 0.01; g.stroke();
    if (!I.logo) { const t = initials(I.school); g.fillStyle = WHITE; g.textAlign = "center"; g.textBaseline = "middle"; const px = fitLine(g, t, (x) => font(["Cinzel Variable", 700], x), size * 0.36, size * 0.7); g.font = font(["Cinzel Variable", 700], px); g.fillText(t, cx, cy + size * 0.02); return; }
    size *= 0.74;
  }
  const iw = I.logo.naturalWidth || 1, ih = I.logo.naturalHeight || 1; const k = Math.min(size / iw, size / ih); g.drawImage(I.logo, cx - (iw * k) / 2, cy - (ih * k) / 2, iw * k, ih * k);
}
function laurel(g: G, cx: number, cy: number, r: number, color: string) {
  const leaf = (len: number, wid: number) => { g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len / 2, -wid, len, 0); g.quadraticCurveTo(len / 2, wid, 0, 0); g.fill(); };
  g.save(); g.fillStyle = color; g.strokeStyle = color;
  for (const side of [1, -1]) {
    g.save(); g.translate(cx, cy); g.scale(side, 1);
    const a0 = Math.PI / 2 + 0.42, a1 = (Math.PI * 3) / 2 - 0.5; g.beginPath(); g.arc(0, 0, r, a0, a1); g.lineWidth = r * 0.022; g.stroke();
    const n = 9; for (let i = 0; i < n; i++) {
      const a = a0 + ((a1 - a0) * (i + 0.5)) / n; const x = Math.cos(a) * r, y = Math.sin(a) * r; const t = a + Math.PI / 2; const len = r * (0.26 - i * 0.008), wid = len * 0.34;
      for (const turn of [-0.62, 0.55]) { g.save(); g.translate(x, y); g.rotate(t + turn); leaf(len, wid); g.restore(); }
    }
    g.save(); g.translate(Math.cos(a1) * r, Math.sin(a1) * r); g.rotate(a1 + Math.PI / 2 + 0.1); leaf(r * 0.2, r * 0.07); g.restore();
    g.restore();
  }
  g.beginPath(); g.arc(cx, cy + r, r * 0.05, 0, Math.PI * 2); g.fill(); g.restore();
}

/* ------------------------------------------------------------ the column of words every design uses */
type Look = {
  align: "center" | "left"; top?: boolean; title: string; accent: string; body: string; kicker: string; school: string; rule: string; facts: string; mark: string;
  cta: [string, string]; ctaText?: boolean; kickerStyle?: "lines" | "pill" | "plain"; pill?: [string, string]; disc?: boolean; ring?: string; shadow?: boolean;
  inline?: boolean; size?: number; ribbon?: [string, string, string]; caps?: boolean;
};
type Item = { k: "logo" | "emblem" | "icon" | "wreath" | "ring"; size: number } | { k: "school" | "kicker" | "title" | "accent" | "rule" | "facts" | "cta" | "motto" } | { k: "body"; optional?: boolean };
type Block = { h: number; gap: number; draw: (y: number) => void; optional?: boolean };

function blocks(g: G, I: PosterInput, items: Item[], L: Look, box: Box, s: number, tall: boolean): Block[] {
  const T = I.type; const W = box.w; const left = L.align === "left"; const ax = left ? box.x : box.x + W / 2; const align = left ? "left" : "center";
  const out: Block[] = [];
  const text = (lines: string[], f: string, lh: number, color: string | ((y: number, h: number) => string | CanvasGradient), gap: number, shadow?: boolean): Block => ({
    h: lines.length * lh, gap, draw: (y) => {
      g.font = f; g.textAlign = align; g.textBaseline = "middle"; g.fillStyle = typeof color === "string" ? color : color(y, lines.length * lh);
      if (shadow) { g.save(); g.shadowColor = "rgba(0,0,0,.28)"; g.shadowBlur = 14 * s; g.shadowOffsetY = 3 * s; }
      lines.forEach((l, i) => g.fillText(l, ax, y + lh * (i + 0.5)));
      if (shadow) g.restore();
    },
  });
  for (const it of items) {
    if (it.k === "logo" || it.k === "emblem" || it.k === "wreath") {
      const useLogo = I.showLogo; if (it.k === "logo" && !useLogo) continue;
      const size = it.size * s; const wreath = it.k === "wreath"; const h = wreath ? size * 1.5 : size;
      out.push({ h, gap: 0, draw: (y) => {
        const cy = y + h / 2; const cx = left ? box.x + size / 2 : ax;
        if (wreath) laurel(g, cx, cy, size * 0.78, L.ring ?? I.p.gold);
        if (useLogo) logo(g, I, cx, cy, size, { disc: L.disc, ring: L.ring });
        else { g.beginPath(); g.arc(cx, cy, size * 0.5, 0, Math.PI * 2); g.strokeStyle = L.ring ?? I.p.gold; g.lineWidth = size * 0.025; g.stroke(); icon(g, I.icon, cx, cy, size * 0.52, L.mark, 1.6); }
      } });
    } else if (it.k === "ring") { const size = it.size * s; out.push({ h: size, gap: 0, draw: (y) => { const cx = left ? box.x + size / 2 : ax, cy = y + size / 2; g.beginPath(); g.arc(cx, cy, size / 2, 0, Math.PI * 2); g.strokeStyle = L.ring ?? I.p.gold; g.lineWidth = Math.max(1.5, 2.5 * s); g.stroke(); icon(g, I.icon, cx, cy, size * 0.55, L.mark, 1.6); } }); }
    else if (it.k === "icon") { const size = it.size * s; out.push({ h: size, gap: 0, draw: (y) => icon(g, I.icon, left ? box.x + size / 2 : ax, y + size / 2, size, L.mark, 1.7) }); }
    else if (it.k === "school") {
      const t = I.school.toUpperCase(); const make = (px: number) => bodyFont(T, px, 650); const px = fitLine(g, t, make, 30 * s, W, 0.16);
      out.push({ h: px * 1.3, gap: 22 * s, draw: (y) => { g.font = make(px); g.fillStyle = L.school; g.textBaseline = "middle"; spaced(g, t, ax, y + px * 0.65, px * 0.16, align); } });
    } else if (it.k === "motto") {
      if (!I.motto) continue; const make = (px: number) => `italic ${T.body[1]} ${px}px "EB Garamond Variable", Georgia, serif`; const px = fitLine(g, I.motto, make, 30 * s, W);
      out.push(text([I.motto], make(px), px * 1.3, L.school, 6 * s));
    } else if (it.k === "kicker") {
      if (!I.kicker) continue; const t = I.kicker.toUpperCase(); const style = L.kickerStyle ?? "lines"; const room = style === "lines" && !left ? W * 0.7 : W * 0.92;
      const make = (px: number) => bodyFont(T, px, 700); const px = fitLine(g, t, make, 31 * s * (L.size ?? 1), room, 0.2); const gap = px * 0.2;
      const h = style === "pill" ? px * 2.1 : px * 1.4;
      out.push({ h, gap: 26 * s, draw: (y) => {
        g.font = make(px); g.textBaseline = "middle"; const tw = spacedWidth(g, t, gap); const cy = y + h / 2;
        if (style === "pill") {
          const [bg, ink] = L.pill ?? [I.p.gold, I.p.deep]; const pw = tw + px * 2, x0 = left ? box.x : ax - pw / 2;
          g.beginPath(); g.roundRect(x0, y, pw, h, h / 2); g.fillStyle = bg; g.fill(); g.fillStyle = ink; spaced(g, t, x0 + px, cy + px * 0.04, gap, "left"); return;
        }
        g.fillStyle = L.kicker; spaced(g, t, left && style === "lines" ? box.x + px * 2.6 : ax, cy, gap, align);
        if (style === "lines") {
          g.strokeStyle = L.rule; g.lineWidth = Math.max(1.5, 2.2 * s); const len = Math.min(px * 2.6, (W - tw) / 2 - px * 0.8);
          g.beginPath(); if (left) { g.moveTo(box.x, cy); g.lineTo(box.x + px * 2, cy); }
          else if (len > 4) { g.moveTo(ax - tw / 2 - px * 0.7, cy); g.lineTo(ax - tw / 2 - px * 0.7 - len, cy); g.moveTo(ax + tw / 2 + px * 0.7, cy); g.lineTo(ax + tw / 2 + px * 0.7 + len, cy); }
          g.stroke();
        }
      } });
    } else if (it.k === "title") {
      if (!I.title) continue; const t = T.caps || L.caps ? I.title.toUpperCase() : I.title; const base = (T.caps ? 92 : T.head[0].startsWith("Unifraktur") ? 112 : 104) * (L.size ?? 1);
      const maxLines = tall ? 4 : 3; const room = L.ribbon ? W * 0.78 : W; let px = base * s; let lines: string[] = [];
      for (;;) { g.font = font(T.head, px); lines = left ? wrap(g, t, room) : balanced(g, t, room); if ((lines.length <= maxLines && widest(g, lines) <= room) || px < base * s * 0.42) break; px *= 0.93; }
      const lh = px * (T.caps ? 1.12 : 1.06); const f = font(T.head, px);
      const fill = L.title === "metal" ? (y: number, h: number) => { const gr = g.createLinearGradient(0, y, 0, y + h); const P = I.p; const st = [mix(P.gold, "#000000", 0.25), mix(P.gold, WHITE, 0.35), mix(P.gold, WHITE, 0.6), P.gold, mix(P.gold, "#000000", 0.3)]; const per = Math.max(1, lines.length); for (let i = 0; i < per; i++) st.forEach((c, j) => gr.addColorStop(Math.min(1, (i + j / 4) / per), c)); return gr; } : L.title;
      const tb = text(lines, f, lh, fill, 20 * s, L.shadow);
      if (L.ribbon) {
        const [bg, tail, ink] = L.ribbon; g.font = f; const rw = Math.min(box.w, widest(g, lines) + px * 1.6); const pad = px * 0.35; const h = tb.h + pad * 2;
        out.push({ h, gap: 24 * s, draw: (y) => {
          const x0 = ax - rw / 2, tw = px * 0.9, drop = px * 0.28;
          for (const sx of [-1, 1]) { const ex = sx < 0 ? x0 : x0 + rw; g.beginPath(); g.moveTo(ex - sx * tw * 0.4, y + drop); g.lineTo(ex + sx * tw, y + drop); g.lineTo(ex + sx * tw * 0.65, y + drop + h / 2); g.lineTo(ex + sx * tw, y + drop + h); g.lineTo(ex - sx * tw * 0.4, y + drop + h); g.closePath(); g.fillStyle = tail; g.fill();
            g.beginPath(); g.moveTo(ex, y + h); g.lineTo(ex, y + h + drop); g.lineTo(ex - sx * tw * 0.4, y + h + drop); g.closePath(); g.fillStyle = mix(tail, "#000000", 0.35); g.fill(); }
          g.save(); g.shadowColor = "rgba(0,0,0,.2)"; g.shadowBlur = 10 * s; g.fillStyle = bg; g.fillRect(x0, y, rw, h); g.restore();
          g.strokeStyle = rgba(WHITE, 0.45); g.lineWidth = 2 * s; g.strokeRect(x0 + 8 * s, y + 8 * s, rw - 16 * s, h - 16 * s);
          text(lines, f, lh, ink, 0).draw(y + pad);
        } });
      } else out.push(tb);
    } else if (it.k === "accent") {
      if (!I.accent) continue; const script = /Vibes|Dancing/.test(T.accent[0]); const base = (script ? 74 : 50) * s * (L.size ?? 1); let px = base; let lines: string[] = [];
      for (;;) { g.font = font(T.accent, px); lines = balanced(g, I.accent, W * 0.95); if (lines.length <= 2 || px < base * 0.5) break; px *= 0.92; }
      out.push(text(lines, font(T.accent, px), px * (script ? 1.18 : 1.25), L.accent, (script ? 10 : 16) * s));
    } else if (it.k === "rule") {
      const w = Math.min(W, 280 * s); out.push({ h: 24 * s, gap: 18 * s, draw: (y) => {
        const cy = y + 12 * s; g.strokeStyle = L.rule; g.lineWidth = Math.max(1.2, 2 * s); const x0 = left ? box.x : ax - w / 2;
        if (left) { g.beginPath(); g.moveTo(x0, cy); g.lineTo(x0 + w * 0.5, cy); g.stroke(); diamond(g, x0 + w * 0.5 + 10 * s, cy, 7 * s, L.rule); return; }
        g.beginPath(); g.moveTo(x0, cy); g.lineTo(ax - 22 * s, cy); g.moveTo(ax + 22 * s, cy); g.lineTo(x0 + w, cy); g.stroke();
        diamond(g, ax, cy, 9 * s, L.rule); diamond(g, ax - 16 * s, cy, 3.5 * s, L.rule); diamond(g, ax + 16 * s, cy, 3.5 * s, L.rule);
      } });
    } else if (it.k === "body") {
      const src = I.body.split("\n").map((x) => x.trim()).filter(Boolean); if (!src.length) continue;
      const px = 38 * s; const f = bodyFont(T, px); g.font = f; const lh = px * 1.32;
      if (src.length > 1) {
        const ind = px * 1.15; const rows = src.map((l) => wrap(g, l, W * 0.94 - ind)); const bw = Math.min(W, ind + Math.max(...rows.map((r) => widest(g, r)))); const h = rows.reduce((n, r) => n + r.length * lh, 0) + (rows.length - 1) * px * 0.32;
        out.push({ h, gap: 28 * s, optional: "optional" in it && it.optional, draw: (y) => {
          const x0 = left ? box.x : ax - bw / 2; let at = y; g.font = f; g.textAlign = "left"; g.textBaseline = "middle";
          for (const r of rows) { diamond(g, x0 + px * 0.35, at + lh / 2, px * 0.17, L.mark); g.fillStyle = L.body; r.forEach((l, i) => g.fillText(l, x0 + ind, at + lh * (i + 0.5))); at += r.length * lh + px * 0.32; }
        } });
      } else out.push({ ...text(wrap(g, src[0], W * 0.94), f, lh, L.body, 28 * s), optional: "optional" in it && it.optional });
    } else if (it.k === "facts") {
      const rows = ([["calendar", I.when], ["pin", I.where]] as [PosterIcon, string][]).filter(([, v]) => v.trim()); if (!rows.length) continue;
      if (L.inline) { const t = rows.map(([, v]) => v).join("   ·   "); const make = (x: number) => bodyFont(T, x, 600); const px = fitLine(g, t, make, 34 * s, W); out.push(text([t], make(px), px * 1.35, L.facts, 30 * s)); continue; }
      const make = (x: number) => bodyFont(T, x, 650); let px = 36 * s; for (const [, v] of rows) px = Math.min(px, fitLine(g, v, make, 36 * s, W - 52 * s)); const lh = px * 1.5;
      out.push({ h: rows.length * lh, gap: 30 * s, draw: (y) => {
        g.font = make(px); g.textBaseline = "middle"; g.textAlign = "left";
        rows.forEach(([ic, v], i) => { const tw = g.measureText(v).width; const iw = px * 1.05, gap = px * 0.45; const x0 = left ? box.x : ax - (tw + iw + gap) / 2; const cy = y + lh * (i + 0.5);
          icon(g, ic, x0 + iw / 2, cy, iw, L.mark, 2); g.fillStyle = L.facts; g.fillText(v, x0 + iw + gap, cy); });
      } });
    } else if (it.k === "cta") {
      if (!I.cta) continue; const t = I.cta.toUpperCase(); const make = (x: number) => bodyFont(T, x, 750);
      const px = fitLine(g, t, make, 32 * s, W * 0.9 - 64 * s, 0.1); g.font = make(px); const tw = spacedWidth(g, t, px * 0.1);
      if (L.ctaText) { out.push({ h: px * 1.8, gap: 34 * s, draw: (y) => { g.font = make(px); g.fillStyle = L.cta[0]; g.textBaseline = "middle"; spaced(g, t, ax, y + px * 0.8, px * 0.1, align); const x0 = left ? box.x : ax - tw / 2; g.fillRect(x0, y + px * 1.55, tw, Math.max(1.5, 2.5 * s)); } }); continue; }
      const h = px * 2.3, pw = tw + px * 2.4;
      out.push({ h, gap: 38 * s, draw: (y) => {
        const x0 = left ? box.x : ax - pw / 2; g.save(); g.shadowColor = "rgba(0,0,0,.18)"; g.shadowBlur = 12 * s; g.shadowOffsetY = 4 * s;
        g.beginPath(); g.roundRect(x0, y, pw, h, h / 2); g.fillStyle = L.cta[0]; g.fill(); g.restore();
        g.font = make(px); g.fillStyle = L.cta[1]; g.textBaseline = "middle"; spaced(g, t, x0 + pw / 2, y + h / 2 + px * 0.04, px * 0.1, "center");
      } });
    }
  }
  return out;
}
/** Lays the words out in a box: smaller until they fit, then spread out a little and centred (or from the top). */
function column(g: G, I: PosterInput, items: Item[], L: Look, box: Box) {
  const tall = I.h / I.w > 1.15; const size = (bs: Block[]) => bs.reduce((n, b, i) => n + b.h + (i ? b.gap : 0), 0);
  const grow = I.h / I.w > 1.5 ? 1.3 : I.h / I.w > 1.15 ? 1.12 : 1;
  const fit = (keepOptional: boolean) => { let s = grow; let bs: Block[] = [];
    for (;;) { bs = blocks(g, I, items, L, box, s, tall).filter((b) => keepOptional || !b.optional); if (size(bs) <= box.h || s < 0.42) break; s *= 0.95; }
    return { s, bs };
  };
  let r = fit(true); if (r.s < 0.8 * grow && r.bs.some((b) => b.optional)) { const r2 = fit(false); if (r2.s > r.s) r = r2; }
  const bs = r.bs; const free = box.h - size(bs); const gaps = Math.max(1, bs.length - 1); const extra = Math.max(0, Math.min((free * 0.55) / gaps, 46 * grow * grow));
  let y = box.y + (L.top ? Math.min(free - extra * gaps, 30) * 0.5 : (free - extra * gaps) / 2);
  bs.forEach((b, i) => { if (i) y += b.gap + extra; b.draw(y); y += b.h; });
}
function footer(g: G, I: PosterInput, x: number, y: number, max: number, color: string, align: "center" | "left" = "center") {
  if (!I.contact.trim()) return; const make = (px: number) => bodyFont(I.type, px, 600); const px = fitLine(g, I.contact, make, 30, max);
  g.font = make(px); g.fillStyle = color; g.textAlign = align; g.textBaseline = "middle"; g.fillText(I.contact, x, y);
}
/** Logo and school name side by side, for designs that keep the name at the top. */
function header(g: G, I: PosterInput, x: number, cy: number, max: number, color: string, o: { disc?: boolean; size?: number; center?: boolean } = {}) {
  const size = o.size ?? 92; const t = I.school.toUpperCase(); const make = (px: number) => bodyFont(I.type, px, 700);
  const room = max - (I.showLogo ? size + 22 : 0); const px = fitLine(g, t, make, 30, room, 0.14); g.font = make(px); const tw = spacedWidth(g, t, px * 0.14);
  const total = (I.showLogo ? size + 22 : 0) + tw; let at = o.center ? x + (max - total) / 2 : x;
  if (I.showLogo) { logo(g, I, at + size / 2, cy, size, { disc: o.disc }); at += size + 22; }
  g.fillStyle = color; g.textBaseline = "middle"; spaced(g, t, at, cy, px * 0.14, "left");
}
const fill = (g: G, c: string | CanvasGradient, x = 0, y = 0, w = 1e5, h = 1e5) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
const lin = (g: G, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]) => { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([k, c]) => gr.addColorStop(k, c)); return gr; };
const rad = (g: G, x: number, y: number, r0: number, r1: number, stops: [number, string][]) => { const gr = g.createRadialGradient(x, y, r0, x, y, r1); stops.forEach(([k, c]) => gr.addColorStop(k, c)); return gr; };

/* ------------------------------------------------------------ the designs */
type Draw = (g: G, I: PosterInput, W: number, H: number) => void;
const DARK = (P: Palette): Look => ({ align: "center", title: WHITE, accent: P.gold, body: rgba(WHITE, 0.88), kicker: rgba(WHITE, 0.9), school: P.gold, rule: P.gold, facts: WHITE, mark: P.gold, cta: [P.gold, P.deep], disc: true });
const LIGHT = (P: Palette): Look => ({ align: "center", title: P.deep, accent: onPaper(P.gold), body: rgba(P.ink, 0.86), kicker: P.main, school: P.ink, rule: P.gold, facts: P.ink, mark: onPaper(P.gold), cta: [P.main, WHITE] });
const ALL: Item[] = [{ k: "logo", size: 150 }, { k: "school" }, { k: "rule" }, { k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "body" }, { k: "facts" }, { k: "cta" }];

const DESIGNS: Record<string, Draw> = {
  frame(g, I, W, H) {
    const P = I.p; fill(g, rad(g, W / 2, H / 2, Math.min(W, H) * 0.2, Math.max(W, H) * 0.75, [[0, mix(P.paper, WHITE, 0.4)], [1, mix(P.paper, P.gold, 0.16)]]));
    g.strokeStyle = P.main; g.lineWidth = 13; g.strokeRect(38, 38, W - 76, H - 76);
    g.strokeStyle = P.gold; g.lineWidth = 3.5; g.strokeRect(60, 60, W - 120, H - 120); g.lineWidth = 1.2; g.strokeRect(69, 69, W - 138, H - 138);
    for (const [x, y, sx, sy] of [[60, 60, 1, 1], [W - 60, 60, -1, 1], [W - 60, H - 60, -1, -1], [60, H - 60, 1, -1]]) {
      const a = Math.atan2(sy, sx) - Math.PI / 4; g.strokeStyle = P.gold; g.lineWidth = 2.6; g.beginPath(); g.arc(x, y, 80, a, a + Math.PI / 2); g.stroke(); g.lineWidth = 1; g.beginPath(); g.arc(x, y, 92, a, a + Math.PI / 2); g.stroke();
      diamond(g, x + sx * 30, y + sy * 30, 14, P.gold); diamond(g, x + sx * 30, y + sy * 30, 6, P.main);
    }
    diamond(g, W / 2, 60, 11, P.gold); diamond(g, W / 2, H - 60, 11, P.gold);
    column(g, I, ALL, { ...LIGHT(P), kicker: P.deep, title: P.main }, { x: 130, y: 128, w: W - 260, h: H - 128 - 175 });
    footer(g, I, W / 2, H - 112, W - 300, rgba(P.ink, 0.72));
  },
  royal(g, I, W, H) {
    const P = I.p; fill(g, rad(g, W / 2, H * 0.34, 0, Math.max(W, H) * 0.85, [[0, mix(P.main, WHITE, 0.1)], [1, P.deep]]));
    g.strokeStyle = rgba(P.gold, 0.06); g.lineWidth = 2; for (let y = 0; y < H + 60; y += 60) for (let x = (y / 60) % 2 ? 30 : 0; x < W + 60; x += 60) { g.beginPath(); g.moveTo(x, y - 16); g.lineTo(x + 16, y); g.lineTo(x, y + 16); g.lineTo(x - 16, y); g.closePath(); g.stroke(); }
    g.globalAlpha = 0.06; icon(g, I.icon, W / 2, H / 2, W * 0.75, P.gold, 1); g.globalAlpha = 1;
    g.strokeStyle = P.gold; g.lineWidth = 4; g.strokeRect(44, 44, W - 88, H - 88); g.lineWidth = 1.4; g.strokeRect(58, 58, W - 116, H - 116);
    for (const y of [44, H - 44]) { g.fillStyle = P.deep; g.fillRect(W / 2 - 70, y - 6, 140, 12); diamond(g, W / 2, y, 16, P.gold); diamond(g, W / 2 - 40, y, 6, P.gold); diamond(g, W / 2 + 40, y, 6, P.gold); }
    column(g, I, ALL, { ...DARK(P), title: "metal", shadow: true }, { x: 130, y: 118, w: W - 260, h: H - 118 - 170 });
    footer(g, I, W / 2, H - 108, W - 300, rgba(WHITE, 0.78));
  },
  photo(g, I, W, H) {
    const P = I.p; const ph = H * (H / W > 1.5 ? 0.45 : 0.47); fill(g, P.deep);
    const pic = new Path2D(); pic.rect(0, 0, W, ph + 90); photoIn(g, I, pic, { x: 0, y: 0, w: W, h: ph + 90 });
    fill(g, lin(g, 0, 0, 0, 230, [[0, "rgba(0,0,0,.55)"], [1, "rgba(0,0,0,0)"]]), 0, 0, W, 230);
    const curve = (o: number) => { const p = new Path2D(); p.moveTo(0, ph + 50 + o); p.quadraticCurveTo(W / 2, ph - 90 + o, W, ph + 50 + o); return p; };
    const panel = curve(0); panel.lineTo(W, H); panel.lineTo(0, H); panel.closePath(); g.fillStyle = lin(g, 0, ph, 0, H, [[0, P.main], [1, P.deep]]); g.fill(panel);
    g.strokeStyle = P.gold; g.lineWidth = 7; g.stroke(curve(-12));
    header(g, I, 60, 100, W - 120, WHITE, { disc: true, size: 96 });
    column(g, I, [{ k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }], { ...DARK(P), kickerStyle: "plain", kicker: P.gold }, { x: 95, y: ph + 30, w: W - 190, h: H - ph - 30 - 120 });
    footer(g, I, W / 2, H - 62, W - 140, rgba(WHITE, 0.78));
  },
  arch(g, I, W, H) {
    const P = I.p; fill(g, lin(g, 0, 0, 0, H, [[0, mix(P.paper, WHITE, 0.5)], [1, mix(P.paper, P.main, 0.07)]]));
    g.strokeStyle = P.main; g.lineWidth = 4; g.strokeRect(32, 32, W - 64, H - 64);
    const aw = W * 0.6, ah = H * (H / W > 1.5 ? 0.36 : 0.37), x0 = (W - aw) / 2, y0 = 150, y1 = y0 + ah;
    const arch = (o: number) => { const p = new Path2D(); p.moveTo(x0 - o, y1 + o); p.lineTo(x0 - o, y0 + aw / 2); p.arc(W / 2, y0 + aw / 2, aw / 2 + o, Math.PI, Math.PI * 2); p.lineTo(x0 + aw + o, y1 + o); p.closePath(); return p; };
    g.save(); g.shadowColor = "rgba(0,0,0,.18)"; g.shadowBlur = 24; g.fillStyle = P.main; g.fill(arch(0)); g.restore();
    photoIn(g, I, arch(0), { x: x0, y: y0, w: aw, h: ah });
    g.strokeStyle = P.main; g.lineWidth = 10; g.stroke(arch(0)); g.strokeStyle = P.gold; g.lineWidth = 3; g.stroke(arch(20));
    const t = I.school.toUpperCase(); const make = (px: number) => bodyFont(I.type, px, 700); const px = fitLine(g, t, make, 28, W - 260, 0.16); g.font = make(px); g.fillStyle = P.main; g.textBaseline = "middle"; const tw = spaced(g, t, W / 2, 92, px * 0.16, "center");
    diamond(g, W / 2 - tw / 2 - 26, 92, 7, P.gold); diamond(g, W / 2 + tw / 2 + 26, 92, 7, P.gold);
    if (I.showLogo) logo(g, I, W / 2, y1 + 4, 124, { disc: true });
    column(g, I, [{ k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }], LIGHT(P), { x: 110, y: y1 + (I.showLogo ? 84 : 46), w: W - 220, h: H - y1 - (I.showLogo ? 84 : 46) - 130 });
    footer(g, I, W / 2, H - 82, W - 200, rgba(P.ink, 0.7));
  },
  ring(g, I, W, H) {
    const P = I.p; fill(g, lin(g, 0, 0, W, H, [[0, mix(P.main, WHITE, 0.06)], [1, P.deep]]));
    g.strokeStyle = rgba(WHITE, 0.07); g.lineWidth = 3; for (let r = 120; r < 700; r += 60) { g.beginPath(); g.arc(W + 40, H + 40, r, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = rgba(P.gold, 0.35); for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) { g.beginPath(); g.arc(W - 90 - x * 26, 80 + y * 26, 3.4, 0, Math.PI * 2); g.fill(); }
    const tall = H / W; const r = W * (tall > 1.5 ? 0.27 : tall > 1.15 ? 0.21 : 0.18), cy = tall > 1.5 ? H * 0.25 : tall > 1.15 ? H * 0.26 : H * 0.29, cx = W / 2;
    g.beginPath(); g.arc(cx, cy, r + 26, 0, Math.PI * 2); g.strokeStyle = P.gold; g.lineWidth = 8; g.stroke();
    g.beginPath(); g.arc(cx, cy, r + 6, 0, Math.PI * 2); g.strokeStyle = WHITE; g.lineWidth = 12; g.stroke();
    const c = new Path2D(); c.arc(cx, cy, r, 0, Math.PI * 2); photoIn(g, I, c, { x: cx - r, y: cy - r, w: 2 * r, h: 2 * r });
    if (I.showLogo) logo(g, I, cx + r * 0.78, cy + r * 0.74, Math.max(90, r * 0.42), { disc: true });
    const t = I.school.toUpperCase(); const make = (px: number) => bodyFont(I.type, px, 700); const px = fitLine(g, t, make, 28, W - 160, 0.16); g.font = make(px); g.fillStyle = P.gold; g.textBaseline = "middle"; spaced(g, t, W / 2, Math.max(48, (cy - r - 26) / 2), px * 0.16, "center");
    column(g, I, [{ k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }], { ...DARK(P), kickerStyle: "plain", kicker: P.gold }, { x: 100, y: cy + r + 62, w: W - 200, h: H - cy - r - 62 - 110 });
    footer(g, I, W / 2, H - 58, W - 160, rgba(WHITE, 0.75));
  },
  ribbon(g, I, W, H) {
    const P = I.p; fill(g, mix(P.paper, WHITE, 0.35)); const band = 172;
    fill(g, lin(g, 0, 0, 0, band, [[0, P.main], [1, P.deep]]), 0, 0, W, band); fill(g, P.gold, 0, band, W, 8);
    fill(g, lin(g, 0, H - 118, 0, H, [[0, P.main], [1, P.deep]]), 0, H - 118, W, 118); fill(g, P.gold, 0, H - 126, W, 8);
    header(g, I, 60, band / 2, W - 120, WHITE, { disc: true, size: 104, center: true });
    g.fillStyle = rgba(P.main, 0.05); for (let i = 0; i < 12; i++) { g.beginPath(); g.arc(W / 2, H / 2, 140 + i * 70, 0, Math.PI * 2); g.lineWidth = 18; g.strokeStyle = rgba(P.main, 0.025); g.stroke(); }
    column(g, I, [{ k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "rule" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }], { ...LIGHT(P), ribbon: [P.main, P.deep, WHITE], cta: [P.deep, WHITE], size: 0.92 }, { x: 90, y: band + 70, w: W - 180, h: H - band - 70 - 126 - 60 });
    footer(g, I, W / 2, H - 59, W - 120, rgba(WHITE, 0.85));
  },
  laurel(g, I, W, H) {
    const P = I.p; fill(g, rad(g, W / 2, H * 0.3, 0, Math.max(W, H) * 0.8, [[0, mix(P.main, WHITE, 0.08)], [1, P.deep]]));
    g.strokeStyle = P.gold; g.lineWidth = 3; g.strokeRect(40, 40, W - 80, H - 80); for (const [x, y] of [[40, 40], [W - 40, 40], [40, H - 40], [W - 40, H - 40]]) sparkle(g, x, y, 22, P.gold);
    const rnd = random(I.seed); for (let i = 0; i < 26; i++) sparkle(g, 80 + rnd() * (W - 160), 70 + rnd() * (H - 140), 3 + rnd() * 5, rgba(P.gold, 0.25 + rnd() * 0.3));
    column(g, I, [{ k: "wreath", size: 150 }, { k: "school" }, { k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }], { ...DARK(P), title: "metal", shadow: true }, { x: 120, y: 100, w: W - 240, h: H - 100 - 150 });
    footer(g, I, W / 2, H - 92, W - 260, rgba(WHITE, 0.75));
  },
  sunburst(g, I, W, H) {
    const P = I.p; const cx = W / 2, cy = H * 0.3; fill(g, P.main);
    for (let i = 0; i < 32; i++) { if (i % 2) continue; const a = (i / 32) * Math.PI * 2, b = ((i + 1) / 32) * Math.PI * 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 3000, cy + Math.sin(a) * 3000); g.lineTo(cx + Math.cos(b) * 3000, cy + Math.sin(b) * 3000); g.closePath(); g.fillStyle = rgba(WHITE, 0.08); g.fill(); }
    fill(g, rad(g, cx, cy, 80, Math.max(W, H) * 0.95, [[0, rgba(P.deep, 0)], [1, rgba(P.deep, 0.92)]]));
    fill(g, rad(g, cx, cy, 0, 300, [[0, rgba(P.gold, 0.4)], [1, rgba(P.gold, 0)]]));
    fill(g, P.deep, 0, H - 104, W, 104); fill(g, P.gold, 0, H - 112, W, 8);
    column(g, I, [{ k: "emblem", size: 160 }, { k: "school" }, { k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }], { ...DARK(P), school: WHITE, kicker: P.gold, kickerStyle: "plain", shadow: true }, { x: 100, y: 70, w: W - 200, h: H - 70 - 150 });
    footer(g, I, W / 2, H - 52, W - 120, rgba(WHITE, 0.85));
  },
  confetti(g, I, W, H) {
    const P = I.p; fill(g, mix(P.paper, WHITE, 0.3)); const rnd = random(I.seed); const cols = P.more;
    for (const [a, b] of [[-20, W / 2], [W / 2, W + 20]]) {
      const sag = 70, y = 40; g.strokeStyle = rgba(P.ink, 0.5); g.lineWidth = 2; g.beginPath(); g.moveTo(a, y); g.quadraticCurveTo((a + b) / 2, y + sag * 2, b, y); g.stroke();
      const n = 7; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; const x = (1 - t) ** 2 * a + 2 * (1 - t) * t * ((a + b) / 2) + t * t * b; const yy = (1 - t) ** 2 * y + 2 * (1 - t) * t * (y + sag * 2) + t * t * y; g.beginPath(); g.moveTo(x - 30, yy); g.lineTo(x + 30, yy); g.lineTo(x, yy + 74); g.closePath(); g.fillStyle = cols[(i + (a < 0 ? 0 : 2)) % cols.length]; g.fill(); }
    }
    for (let i = 0; i < 90; i++) {
      const x = rnd() * W, y = 190 + rnd() * (H - 190); if ((x > 150 && x < W - 150 && y > 210 && y < H - 160) || (x > 90 && x < W - 90 && y > H - 120 && y < H - 40)) continue;
      g.save(); g.translate(x, y); g.rotate(rnd() * Math.PI); g.fillStyle = cols[Math.floor(rnd() * cols.length)]; const k = rnd();
      if (k < 0.45) g.fillRect(-7, -15, 14, 30); else if (k < 0.75) { g.beginPath(); g.arc(0, 0, 8, 0, Math.PI * 2); g.fill(); } else { g.strokeStyle = g.fillStyle; g.lineWidth = 5; g.lineCap = "round"; g.beginPath(); g.moveTo(-16, 0); g.bezierCurveTo(-8, -12, 0, 12, 8, 0); g.bezierCurveTo(12, -6, 16, -4, 18, -2); g.stroke(); }
      g.restore();
    }
    column(g, I, ALL, { ...LIGHT(P), kickerStyle: "pill", pill: [P.main, WHITE], rule: P.gold }, { x: 150, y: 200, w: W - 300, h: H - 200 - 150 });
    footer(g, I, W / 2, H - 80, W - 200, rgba(P.ink, 0.72));
  },
  chitenge(g, I, W, H) {
    const P = I.p; fill(g, mix(P.paper, P.gold, 0.06)); const bh = 156;
    const band = (y0: number, up: boolean) => {
      fill(g, P.main, 0, y0, W, bh); const st = bh * 0.1, tri = bh * 0.25, dm = bh * 0.3; fill(g, P.deep, 0, y0, W, st); fill(g, P.deep, 0, y0 + bh - st, W, st);
      const step = tri * 1.6;
      for (const [yy, down, color] of [[y0 + st, true, P.more[1] ?? P.gold], [y0 + bh - st - tri, false, P.more[0] ?? P.gold]] as [number, boolean, string][]) for (let x = 0; x < W + step; x += step) { g.beginPath(); if (down) { g.moveTo(x, yy); g.lineTo(x + step, yy); g.lineTo(x + step / 2, yy + tri); } else { g.moveTo(x, yy + tri); g.lineTo(x + step, yy + tri); g.lineTo(x + step / 2, yy); } g.closePath(); g.fillStyle = color; g.fill(); }
      const cy = y0 + st + tri + dm / 2; for (let x = step / 2; x < W + step; x += step) { diamond(g, x, cy, dm * 0.42, P.paper); diamond(g, x, cy, dm * 0.18, up ? P.deep : P.more[2] ?? P.deep); g.beginPath(); g.arc(x + step / 2, cy, 4, 0, Math.PI * 2); g.fillStyle = P.paper; g.fill(); }
    };
    band(0, true); band(H - bh, false);
    for (const x of [26, W - 26]) { fill(g, P.gold, x - 4, bh, 8, H - 2 * bh); fill(g, P.main, x + (x < W / 2 ? 14 : -16), bh, 2, H - 2 * bh); }
    if (I.showLogo) logo(g, I, W / 2, bh, 128, { disc: true });
    column(g, I, [{ k: "school" }, { k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "rule" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }], { ...LIGHT(P), school: P.deep, title: P.deep, accent: P.main }, { x: 100, y: bh + (I.showLogo ? 90 : 50), w: W - 200, h: H - 2 * bh - (I.showLogo ? 90 : 50) - 90 });
    footer(g, I, W / 2, H - bh - 44, W - 160, rgba(P.ink, 0.72));
  },
  notice(g, I, W, H) {
    const P = I.p; fill(g, mix(P.paper, WHITE, 0.55)); const m = 84; fill(g, P.main, 0, 0, W, 16);
    const ls = 140; if (I.showLogo) logo(g, I, m + ls / 2, 70 + ls / 2, ls);
    const tx = I.showLogo ? m + ls + 36 : m; const tw = W - tx - m; g.textAlign = "left"; g.textBaseline = "middle";
    const make = (px: number) => font(I.type.head, px); let px = 50; g.font = make(px); let lines = wrap(g, I.type.caps ? I.school.toUpperCase() : I.school, tw); while ((lines.length > 2 || widest(g, lines) > tw) && px > 26) { px *= 0.93; g.font = make(px); lines = wrap(g, I.type.caps ? I.school.toUpperCase() : I.school, tw); }
    const motto = I.motto ? 34 : 0; const top = 70 + ls / 2 - (lines.length * px * 1.12 + motto) / 2; g.fillStyle = P.deep; lines.forEach((l, i) => g.fillText(l, tx, top + px * 1.12 * (i + 0.5)));
    if (I.motto) { g.font = `italic 500 26px "EB Garamond Variable", Georgia, serif`; g.fillStyle = rgba(P.ink, 0.7); g.fillText(I.motto, tx, top + lines.length * px * 1.12 + 18); }
    const hy = 70 + ls + 34; fill(g, P.main, m, hy, W - 2 * m, 8); fill(g, P.gold, m, hy + 14, W - 2 * m, 3);
    g.globalAlpha = 0.05; icon(g, I.icon, W - 250, H - 300, 420, P.main, 1); g.globalAlpha = 1;
    column(g, I, [{ k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "body" }, { k: "facts" }, { k: "cta" }], { ...LIGHT(P), align: "left", top: true, kickerStyle: "pill", pill: [P.main, WHITE], title: P.deep, cta: [P.deep, WHITE], size: 0.86 }, { x: m, y: hy + 64, w: W - 2 * m, h: H - hy - 64 - 130 });
    fill(g, rgba(P.ink, 0.2), m, H - 108, W - 2 * m, 2); footer(g, I, m, H - 66, W - 2 * m, rgba(P.ink, 0.72), "left");
  },
  side(g, I, W, H) {
    const P = I.p; fill(g, mix(P.paper, WHITE, 0.4)); const story = H / W > 1.5;
    if (story) {
      const ph = H * 0.27; fill(g, lin(g, 0, 0, W, ph, [[0, P.main], [1, P.deep]]), 0, 0, W, ph); fill(g, P.gold, 0, ph, W, 10);
      g.globalAlpha = 0.14; icon(g, I.icon, W - 170, ph - 150, 300, P.gold, 1.2); g.globalAlpha = 1;
      if (I.showLogo) logo(g, I, 90 + 80, ph / 2 - 40, 160, { disc: true });
      const t = I.school.toUpperCase(); const make = (px: number) => bodyFont(I.type, px, 700); const px = fitLine(g, t, make, 34, W - 180, 0.14); g.font = make(px); g.fillStyle = WHITE; g.textBaseline = "middle"; spaced(g, t, 90, ph / 2 + (I.showLogo ? 90 : 0), px * 0.14, "left");
      column(g, I, [{ k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "rule" }, { k: "body" }, { k: "facts" }, { k: "cta" }], { ...LIGHT(P), align: "left", title: P.deep }, { x: 90, y: ph + 90, w: W - 180, h: H - ph - 90 - 150 });
      footer(g, I, 90, H - 80, W - 180, rgba(P.ink, 0.7), "left"); return;
    }
    const pw = W * 0.36; fill(g, lin(g, 0, 0, 0, H, [[0, P.main], [1, P.deep]]), 0, 0, pw, H); fill(g, P.gold, pw, 0, 8, H);
    g.strokeStyle = rgba(WHITE, 0.08); g.lineWidth = 2; for (let y = -pw; y < H; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(pw, y + pw); g.stroke(); }
    const ls = 170; let y = 80; if (I.showLogo) { logo(g, I, pw / 2, y + ls / 2, ls, { disc: true }); y += ls + 40; }
    const make = (px: number) => bodyFont(I.type, px, 700); let px = 32; g.font = make(px); const t = I.school.toUpperCase(); let lines = wrap(g, t, pw - 70); while ((lines.length > 4 || widest(g, lines) > pw - 70) && px > 18) { px *= 0.93; g.font = make(px); lines = wrap(g, t, pw - 70); }
    g.fillStyle = WHITE; g.textAlign = "center"; g.textBaseline = "middle"; lines.forEach((l, i) => g.fillText(l, pw / 2, y + px * 1.25 * (i + 0.5))); y += lines.length * px * 1.25 + 14;
    if (I.motto) { g.font = `italic 500 24px "EB Garamond Variable", Georgia, serif`; g.fillStyle = rgba(WHITE, 0.8); const ml = wrap(g, I.motto, pw - 70).slice(0, 3); ml.forEach((l, i) => g.fillText(l, pw / 2, y + 30 * (i + 0.5))); }
    const r = pw * 0.3; g.beginPath(); g.arc(pw / 2, H - r - 80, r, 0, Math.PI * 2); g.strokeStyle = rgba(P.gold, 0.8); g.lineWidth = 4; g.stroke(); icon(g, I.icon, pw / 2, H - r - 80, r * 1.05, P.gold, 1.4);
    const x = pw + 70; column(g, I, [{ k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "rule" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }], { ...LIGHT(P), align: "left", title: P.deep, size: 0.86 }, { x, y: 90, w: W - x - 70, h: H - 90 - 150 });
    footer(g, I, x, H - 70, W - x - 50, rgba(P.ink, 0.7), "left");
  },
  wave(g, I, W, H) {
    const P = I.p; fill(g, mix(P.paper, WHITE, 0.35));
    const top = new Path2D(); top.moveTo(0, 0); top.lineTo(W, 0); top.lineTo(W, 190); top.bezierCurveTo(W * 0.68, 120, W * 0.32, 300, 0, 230); top.closePath(); g.fillStyle = lin(g, 0, 0, W, 0, [[0, P.deep], [1, P.main]]); g.fill(top);
    g.strokeStyle = P.gold; g.lineWidth = 6; g.beginPath(); g.moveTo(W, 212); g.bezierCurveTo(W * 0.68, 142, W * 0.32, 322, 0, 252); g.stroke();
    const b1 = new Path2D(); b1.moveTo(0, H - 170); b1.bezierCurveTo(W * 0.35, H - 290, W * 0.7, H - 70, W, H - 220); b1.lineTo(W, H); b1.lineTo(0, H); b1.closePath(); g.fillStyle = P.gold; g.fill(b1);
    const b2 = new Path2D(); b2.moveTo(0, H - 150); b2.bezierCurveTo(W * 0.35, H - 262, W * 0.7, H - 48, W, H - 196); b2.lineTo(W, H); b2.lineTo(0, H); b2.closePath(); g.fillStyle = P.main; g.fill(b2);
    const b3 = new Path2D(); b3.moveTo(0, H - 90); b3.bezierCurveTo(W * 0.4, H - 190, W * 0.7, H - 10, W, H - 120); b3.lineTo(W, H); b3.lineTo(0, H); b3.closePath(); g.fillStyle = P.deep; g.fill(b3);
    header(g, I, 70, 96, W - 140, WHITE, { disc: true, size: 100 });
    column(g, I, [{ k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }], LIGHT(P), { x: 100, y: 300, w: W - 200, h: H - 300 - 290 });
    footer(g, I, W / 2, H - 44, W - 140, rgba(WHITE, 0.88));
  },
  minimal(g, I, W, H) {
    const P = I.p; fill(g, mix(P.paper, WHITE, 0.5)); g.strokeStyle = rgba(P.ink, 0.35); g.lineWidth = 1.5; g.strokeRect(54, 54, W - 108, H - 108);
    fill(g, P.main, W / 2 - 50, 54, 100, 6); fill(g, P.main, W / 2 - 50, H - 60, 100, 6);
    column(g, I, [{ k: "logo", size: 110 }, { k: "school" }, { k: "kicker" }, { k: "title" }, { k: "rule" }, { k: "accent" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }],
      { ...LIGHT(P), school: rgba(P.ink, 0.7), kickerStyle: "plain", ctaText: true, cta: [P.main, WHITE], inline: true, facts: rgba(P.ink, 0.8) }, { x: 150, y: 130, w: W - 300, h: H - 130 - 180 });
    footer(g, I, W / 2, H - 112, W - 260, rgba(P.ink, 0.6));
  },
  starry(g, I, W, H) {
    const P = I.p; fill(g, lin(g, 0, 0, 0, H, [[0, P.deep], [1, mix(P.deep, "#000000", 0.55)]])); fill(g, rad(g, W / 2, 0, 0, W * 0.9, [[0, rgba(P.gold, 0.22)], [1, rgba(P.gold, 0)]]));
    const rnd = random(I.seed); for (let i = 0; i < 170; i++) { g.beginPath(); g.arc(rnd() * W, rnd() * H, 0.8 + rnd() * 2.2, 0, Math.PI * 2); g.fillStyle = rgba(WHITE, 0.25 + rnd() * 0.6); g.fill(); }
    for (let i = 0; i < 11; i++) { const x = rnd() * W, y = rnd() * H; if (x > 170 && x < W - 170 && y > 160 && y < H - 160) continue; sparkle(g, x, y, 12 + rnd() * 22, rgba(P.gold, 0.6 + rnd() * 0.4)); }
    const moon = I.icon === "moon"; if (moon) { const mx = W - 175, my = 250; g.save(); const cut = new Path2D(); cut.rect(0, 0, W, H); cut.arc(mx + 34, my - 26, 70, 0, Math.PI * 2); g.clip(cut, "evenodd"); g.shadowColor = rgba(P.gold, 0.6); g.shadowBlur = 30; g.beginPath(); g.arc(mx, my, 76, 0, Math.PI * 2); g.fillStyle = P.gold; g.fill(); g.restore(); }
    g.strokeStyle = rgba(P.gold, 0.7); g.lineWidth = 2; g.strokeRect(40, 40, W - 80, H - 80);
    header(g, I, 80, 110, W - 160, P.gold, { disc: true, size: 84, center: true });
    column(g, I, [...(moon ? [] : [{ k: "icon", size: 150 } as Item]), { k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }], { ...DARK(P), title: "metal", shadow: true }, { x: 120, y: 190, w: W - 240, h: H - 190 - 140 });
    footer(g, I, W / 2, H - 86, W - 220, rgba(WHITE, 0.75));
  },
  memorial(g, I, W, H) {
    const P = I.p; fill(g, rad(g, W / 2, H * 0.2, 0, Math.max(W, H), [[0, mix(P.main, WHITE, 0.06)], [1, P.deep]]));
    g.strokeStyle = rgba(P.gold, 0.85); g.lineWidth = 2.5; g.strokeRect(44, 44, W - 88, H - 88); g.lineWidth = 1; g.strokeRect(56, 56, W - 112, H - 112);
    const t = I.school.toUpperCase(); const make = (px: number) => bodyFont(I.type, px, 650); const px = fitLine(g, t, make, 26, W - 240, 0.18); g.font = make(px); g.fillStyle = P.gold; g.textBaseline = "middle"; spaced(g, t, W / 2, 112, px * 0.18, "center");
    let y = 160; const items: Item[] = [{ k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "rule" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }];
    if (I.photo) {
      const tall = H / W; const rx = W * (tall > 1.5 ? 0.24 : 0.15), ry = rx * 1.25, cx = W / 2, cy = y + ry + 14;
      g.beginPath(); g.ellipse(cx, cy, rx + 16, ry + 16, 0, 0, Math.PI * 2); g.strokeStyle = P.gold; g.lineWidth = 4; g.stroke();
      const o = new Path2D(); o.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); photoIn(g, I, o, { x: cx - rx, y: cy - ry, w: 2 * rx, h: 2 * ry }); y = cy + ry + 50;
    } else items.unshift({ k: "ring", size: 130 });
    column(g, I, items, { ...DARK(P), title: mix(P.paper, P.gold, 0.15), kicker: rgba(WHITE, 0.75), kickerStyle: "plain", ctaText: true, cta: [P.gold, P.deep], disc: true, ring: P.gold }, { x: 130, y, w: W - 260, h: H - y - 150 });
    footer(g, I, W / 2, H - 98, W - 260, rgba(WHITE, 0.7));
  },
  stripes(g, I, W, H) {
    const P = I.p; fill(g, mix(P.paper, WHITE, 0.6)); const story = H / W > 1.5; const sq = H / W < 1.15; const s0 = H * (story ? 0.7 : sq ? 0.76 : 0.72), s1 = H * (story ? 0.6 : sq ? 0.64 : 0.6);
    const pic = new Path2D(); pic.moveTo(0, s0); pic.lineTo(W, s1); pic.lineTo(W, H); pic.lineTo(0, H); pic.closePath(); photoIn(g, I, pic, { x: 0, y: s1, w: W, h: H - s1 });
    const strip = (o0: number, o1: number, c: string) => { g.beginPath(); g.moveTo(0, s0 - o0); g.lineTo(W, s1 - o0); g.lineTo(W, s1 - o1); g.lineTo(0, s0 - o1); g.closePath(); g.fillStyle = c; g.fill(); };
    strip(70, 22, P.main); strip(22, 0, P.gold);
    const foot = new Path2D(); foot.moveTo(0, H - 110); foot.lineTo(W, H - 190); foot.lineTo(W, H); foot.lineTo(0, H); foot.closePath(); g.fillStyle = P.deep; g.fill(foot);
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(W - 260 + i * 60, 0); g.lineTo(W, 260 - i * 60); g.lineTo(W, 260 - i * 60 + 22); g.lineTo(W - 282 + i * 60, 0); g.closePath(); g.fillStyle = i % 2 ? P.gold : P.main; g.fill(); }
    header(g, I, 80, 104, W - 380, P.deep, { size: 100 });
    column(g, I, [{ k: "kicker" }, { k: "title" }, { k: "accent" }, { k: "body", optional: true }, { k: "facts" }, { k: "cta" }], { ...LIGHT(P), align: "left", top: true, kickerStyle: "pill", pill: [P.main, WHITE], title: P.deep, caps: I.type.head[0].startsWith("Figtree"), cta: [P.deep, WHITE] }, { x: 80, y: 196, w: W - 160, h: s1 - 70 - 40 - 196 });
    footer(g, I, 80, H - 50, W - 160, rgba(WHITE, 0.88), "left");
  },
  bubbles(g, I, W, H) {
    const P = I.p; fill(g, P.paper); const rnd = random(I.seed); const cols = P.more; const strong = cols.filter((c) => light(c) < 0.58); const c0 = strong[0] ?? P.main, c1 = strong[strong.length - 1] ?? P.main;
    const spots: [number, number, number][] = [[0, 0, 0.26], [1, 0, 0.18], [0, 1, 0.2], [1, 1, 0.28], [0, 0.55, 0.1], [1, 0.4, 0.12], [0.5, 0, 0.08], [0.6, 1, 0.1]];
    spots.forEach(([x, y, r], i) => { g.beginPath(); g.arc(x * W + (rnd() - 0.5) * 60, y * H + (rnd() - 0.5) * 60, r * W, 0, Math.PI * 2); g.fillStyle = cols[i % cols.length]; g.globalAlpha = 0.92; g.fill(); g.globalAlpha = 1; });
    for (let i = 0; i < 26; i++) { const x = rnd() * W, y = rnd() * H; if (i % 3 === 0) sparkle(g, x, y, 8 + rnd() * 12, cols[i % cols.length]); else { g.beginPath(); g.arc(x, y, 5 + rnd() * 9, 0, Math.PI * 2); g.strokeStyle = cols[(i + 1) % cols.length]; g.lineWidth = 4; g.stroke(); } }
    const card = { x: 92, y: 140, w: W - 184, h: H - 140 - 130 };
    g.save(); g.shadowColor = "rgba(0,0,0,.16)"; g.shadowBlur = 40; g.shadowOffsetY = 12; g.beginPath(); g.roundRect(card.x, card.y, card.w, card.h, 64); g.fillStyle = WHITE; g.fill(); g.restore();
    g.setLineDash([14, 12]); g.strokeStyle = rgba(P.main, 0.35); g.lineWidth = 3; g.beginPath(); g.roundRect(card.x + 18, card.y + 18, card.w - 36, card.h - 36, 50); g.stroke(); g.setLineDash([]);
    column(g, I, ALL, { ...LIGHT(P), school: P.main, kickerStyle: "pill", pill: [c0, WHITE], title: P.deep, accent: c1, mark: c0, cta: [c1, WHITE], rule: c0 }, { x: card.x + 70, y: card.y + 56, w: card.w - 140, h: card.h - 150 });
    footer(g, I, W / 2, card.y + card.h - 58, card.w - 120, rgba(P.ink, 0.72));
  },
};
export const DESIGN_KEYS = Object.keys(DESIGNS);

/** Draws a poster at its full size times k (k below 1 for the small pictures in the gallery). */
export function drawPoster(canvas: HTMLCanvasElement, I: PosterInput, k = 1) {
  const w = Math.round(I.w * k), h = Math.round(I.h * k); if (canvas.width !== w) canvas.width = w; if (canvas.height !== h) canvas.height = h;
  const g = canvas.getContext("2d"); if (!g) return; g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, I.w, I.h); g.imageSmoothingQuality = "high";
  g.save(); (DESIGNS[I.layout] ?? DESIGNS.frame)(g, I, I.w, I.h); g.restore();
}
/** The fonts the posters use. A canvas draws with a font only once the browser has it. */
const FONTS = ['700 40px "Cinzel Variable"', '400 40px "Great Vibes"', '800 40px "Playfair Display Variable"', 'italic 500 40px "Playfair Display Variable"', '500 40px "EB Garamond Variable"', 'italic 500 40px "EB Garamond Variable"', '800 40px "Figtree Variable"', '600 40px "Figtree Variable"', '700 40px "Dancing Script Variable"', '800 40px "Baloo 2 Variable"', '500 40px "Baloo 2 Variable"', '700 40px "UnifrakturCook"'];
export const fontsReady = () => Promise.all(FONTS.map((f) => document.fonts.load(f, "AaBb·").catch(() => []))).then(() => undefined);
