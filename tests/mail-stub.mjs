/* A stand-in mail server for tests. It keeps every email it is given and sends nothing anywhere.
   As a program: node tests/mail-stub.mjs 2525 (mail on that port, the list as JSON on the next one) */
import net from "node:net"; import http from "node:http"; import { pathToFileURL } from "node:url";
/** Accepts the user "school@mail.test" with the password "right". Addresses starting with "gone" don't exist. */
export function mailServer(mails = []) {
  return net.createServer((c) => {
    let buf = "", data = false, to = [], step = 0, user = ""; const say = (x) => c.write(`${x}\r\n`); say("220 stub"); c.on("error", () => {});
    c.on("data", (d) => { buf += d.toString("utf8"); for (;;) {
      if (data) { const end = buf.indexOf("\r\n.\r\n"); if (end < 0) return; mails.push({ to, raw: buf.slice(0, end) }); buf = buf.slice(end + 5); data = false; to = []; say("250 ok"); continue; }
      const nl = buf.indexOf("\r\n"); if (nl < 0) return; const line = buf.slice(0, nl); buf = buf.slice(nl + 2); const cmd = line.slice(0, 4).toUpperCase(); const b64 = (x) => Buffer.from(x, "base64").toString();
      if (step) { if (step === 1) { user = b64(line); step = 2; say("334 UGFzc3dvcmQ6"); } else { step = 0; say(user === "school@mail.test" && b64(line) === "right" ? "235 ok" : "535 5.7.8 wrong password"); } }
      else if (cmd === "EHLO") c.write("250-stub\r\n250 AUTH PLAIN LOGIN\r\n"); else if (cmd === "AUTH") { const p = line.split(" "); if (p[1] === "LOGIN") { step = 1; say("334 VXNlcm5hbWU6"); } else { const [, u, w] = b64(p[2] ?? "").split("\0"); say(u === "school@mail.test" && w === "right" ? "235 ok" : "535 5.7.8 wrong password"); } }
      else if (cmd === "RCPT") { const a = /<(.+?)>/.exec(line)?.[1] ?? ""; if (a.startsWith("gone")) say("550 5.1.1 no such person"); else { to.push(a); say("250 ok"); } }
      else if (cmd === "DATA") { data = true; say("354 go"); } else if (cmd === "QUIT") { say("221 bye"); c.end(); } else { if (cmd === "RSET") to = []; say("250 ok"); }
    } });
  });
}
/** The readable parts of an email: subject, text and web page. */
export function readMail({ to, raw }) {
  const headers = raw.slice(0, raw.indexOf("\r\n\r\n")).replace(/\r\n[ \t]+/g, " "); const word = (x) => x.replace(/=\?utf-8\?(q|b)\?(.*?)\?=\s*/gi, (_, k, v) => k.toLowerCase() === "b" ? Buffer.from(v, "base64").toString() : decodeURIComponent(v.replace(/_/g, " ").replace(/%/g, "%25").replace(/=([0-9A-F]{2})/gi, "%$1")));
  const head = (n) => word(new RegExp(`^${n}: (.*)$`, "im").exec(headers)?.[1] ?? ""); const part = (type) => { const m = new RegExp(`Content-Type: ${type}[^\\r\\n]*\\r\\n((?:[^\\r\\n]+\\r\\n)*)\\r\\n([\\s\\S]*?)(?=\\r\\n--|$)`, "i").exec(raw); if (!m) return ""; if (/base64/i.test(m[1])) return Buffer.from(m[2], "base64").toString(); if (!/quoted/i.test(m[1])) return m[2]; return Buffer.from(m[2].replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString(); };
  return { to, from: head("From"), subject: head("Subject"), replyTo: head("Reply-To"), unsubscribe: head("List-Unsubscribe"), text: part("text/plain"), html: part("text/html") };
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) { const port = Number(process.argv[2] ?? 2525); const mails = []; mailServer(mails).listen(port, "127.0.0.1"); http.createServer((_, r) => { r.setHeader("Content-Type", "application/json"); r.end(JSON.stringify(mails.map(readMail))); }).listen(port + 1, "127.0.0.1", () => console.log("mail stub ready")); }
