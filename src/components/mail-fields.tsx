"use client";
import { useState } from "react";
import { Input } from "@/components/ui";

type Saved = { service: string; fromEmail: string; host: string; port: number; username: string };
/** Shows only what the chosen mail service needs. The saved password is never sent to the page. */
export function MailFields({ saved }: { saved: Saved | null }) {
  const [service, pick] = useState(saved?.service ?? "gmail"); const kept = saved?.service === service; const other = service === "other";
  return <><div className="fields">
    <div><label htmlFor="service">Mail service</label><select id="service" name="service" value={service} onChange={(e) => pick(e.target.value)}><option value="gmail">Gmail (a normal Google account)</option><option value="resend">Resend (needs your own web address)</option><option value="other">Another mail service</option></select></div>
    <Input key={`from-${service}`} label="Send from this email address" name="fromEmail" type="email" required defaultValue={kept ? saved.fromEmail : ""} autoComplete="off" />
    {other && <><Input label="Mail server" name="host" required defaultValue={kept ? saved.host : ""} placeholder="mail.example.com" autoComplete="off" /><Input label="Port" name="port" type="number" min={1} max={65535} required defaultValue={kept ? saved.port : 587} /><Input label="User name" name="username" defaultValue={kept ? saved.username : ""} hint="Leave empty if it is the email address" autoComplete="off" /></>}
    <Input key={`pw-${service}`} label={service === "gmail" ? "App password" : service === "resend" ? "API key" : "Password"} name="password" type="password" required={!kept} placeholder={kept ? "Saved. Leave empty to keep it." : undefined} autoComplete="new-password" hint={service === "gmail" ? "16 letters from Google, not your normal password" : undefined} />
    <Input label="Send a test email to" name="testTo" type="email" hint="Leave empty to test with the address above" autoComplete="off" />
  </div>
  {service === "gmail" && <div className="note stack-s small"><p><b>How to get the app password</b></p><ol style={{ paddingLeft: "1.2rem" }}><li>Use a Google account made for this, such as yourschoolsystem@gmail.com. Parents see this address.</li><li>In that account, turn on <a href="https://myaccount.google.com/signinoptions/twosv" target="_blank" rel="noreferrer">2-Step Verification</a>.</li><li>Open <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">App passwords</a>, type any name, and copy the 16 letters here.</li></ol><p>Gmail sends to about 500 people a day. For more schools than that, use Resend or another mail service.</p></div>}
  {service === "resend" && <p className="note small">The address must be on your own web address (domain), confirmed at resend.com. It can't be a Gmail address.</p>}</>;
}
