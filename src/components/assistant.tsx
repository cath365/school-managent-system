"use client";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useChat } from "@ai-sdk/react";
import "./assistant.css";
import { DefaultChatTransport, getToolName, isTextUIPart, isToolUIPart, type UIMessage } from "ai/ui";

export type ChatWords = {
  ask: string; send: string; stop: string; again: string; fresh: string; copy: string; copied: string; you: string; ai: string;
  thinking: string; looked: string; tools: Record<string, string>; failed: string; check: string; hello: string; slow: string;
};

/** **bold** and lines starting "- " (what the assistant is asked to write), and nothing else, so nothing it writes can run in the page. */
function Said({ text }: { text: string }) {
  const bold = (line: string) => line.split(/(\*\*[^*]+\*\*)/g).map((x, i) => (x.startsWith("**") && x.endsWith("**") && x.length > 4 ? <b key={i}>{x.slice(2, -2)}</b> : <Fragment key={i}>{x}</Fragment>));
  const blocks: ReactNode[] = []; let list: string[] = [];
  const flush = () => { if (list.length) blocks.push(<ul key={blocks.length}>{list.map((x, i) => <li key={i}>{bold(x)}</li>)}</ul>); list = []; };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd(); const item = /^\s*(?:[-•*]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) { list.push(item[1]); continue; } flush();
    if (line.trim()) blocks.push(<p key={blocks.length}>{bold(line.replace(/^#+\s*/, ""))}</p>);
  }
  flush(); return <>{blocks}</>;
}
const textOf = (m: UIMessage) => m.parts.filter(isTextUIPart).map((p) => p.text).join("");

export function Assistant({ w, starters, api = "/app/assistant/chat" }: { w: ChatWords; starters: string[]; api?: string }) {
  const transport = useMemo(() => new DefaultChatTransport({ api }), [api]);
  const { messages, sendMessage, status, stop, error, setMessages, regenerate, clearError } = useChat({ transport });
  const [input, setInput] = useState(""); const [copied, setCopied] = useState(""); const end = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";
  // A slow answer (Groq's free plan waits for its next minute) says so, rather than looking stuck
  const [slow, setSlow] = useState(false);
  useEffect(() => { if (!busy) { setSlow(false); return; } const t = setTimeout(() => setSlow(true), 12000); return () => clearTimeout(t); }, [busy]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [messages, status]);
  const send = (text: string) => { const q = text.trim(); if (!q || busy) return; clearError(); void sendMessage({ text: q }); setInput(""); };
  const copy = async (m: UIMessage) => { try { await navigator.clipboard.writeText(textOf(m)); setCopied(m.id); setTimeout(() => setCopied(""), 2000); } catch { /* no clipboard */ } };
  return <div className="ai-chat" id="ai-chat" data-status={status}>
    {!messages.length && <div className="ai-hello"><p className="ai-hello-q">{w.hello}</p><div className="ai-starters">{starters.map((x) => <button key={x} type="button" className="ai-starter" onClick={() => send(x)}>{x}</button>)}</div></div>}
    <div className="ai-log" aria-live="polite">
      {messages.map((m) => <div key={m.id} className={`ai-msg ai-${m.role}`} data-role={m.role}>
        <div className="ai-who">{m.role === "user" ? w.you : w.ai}</div>
        {m.parts.map((p, i) => isTextUIPart(p) ? <div key={i} className="ai-text"><Said text={p.text} /></div>
          : isToolUIPart(p) ? <div key={i} className="ai-tool small muted" data-tool={getToolName(p)}>{w.looked}: {w.tools[getToolName(p)] ?? getToolName(p)}{p.state !== "output-available" && p.state !== "output-error" ? "…" : ""}</div> : null)}
        {m.role === "assistant" && textOf(m) && !(busy && m === messages.at(-1)) && <div className="row ai-actions"><button type="button" className="link small" onClick={() => copy(m)}>{copied === m.id ? w.copied : w.copy}</button></div>}
      </div>)}
      {status === "submitted" && <div className="ai-msg ai-assistant"><div className="ai-who">{w.ai}</div><p className="muted ai-wait">{w.thinking}</p></div>}
      {busy && slow && <p className="small muted ai-slow" id="ai-slow">{w.slow}</p>}
      {error && <div className="note bad" role="alert" id="ai-error">{error.message && error.message.length < 300 && !/^\s*[{<]/.test(error.message) ? error.message : w.failed} <button type="button" className="link" onClick={() => { clearError(); void regenerate(); }}>{w.again}</button></div>}
      <div ref={end} />
    </div>
    <form className="ai-ask" onSubmit={(e) => { e.preventDefault(); send(input); }}>
      <label htmlFor="ai-input" className="sr">{w.ask}</label>
      <div className="ai-box">
        <textarea id="ai-input" value={input} rows={1} maxLength={4000} placeholder={w.ask} onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input); } }} />
        {busy ? <button type="button" className="btn" onClick={() => stop()}>{w.stop}</button> : <button type="submit" className="btn primary" disabled={!input.trim()}>{w.send}</button>}
      </div>
      {messages.length > 0 && !busy && <div className="row between"><span className="small muted">{w.check}</span><button type="button" className="btn slim" onClick={() => { setMessages([]); clearError(); }}>{w.fresh}</button></div>}
    </form>
  </div>;
}
