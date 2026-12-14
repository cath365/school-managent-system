import { SOCIAL, socialOn, type Social } from "@/lib/social";

const MARK: Record<Social, React.ReactNode> = {
  google: <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" /><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" /><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" /><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>,
  facebook: <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="12" r="12" fill="#1877F2" /><path fill="#fff" d="M16.67 15.47 17.2 12h-3.33V9.75c0-.95.46-1.87 1.96-1.87h1.51V4.92s-1.37-.23-2.68-.23c-2.74 0-4.53 1.66-4.53 4.67V12H7.08v3.47h3.05v8.39a12.1 12.1 0 0 0 3.74 0v-8.39z" /></svg>,
};
/** "Continue with Google" and "Continue with Facebook", for the services that are set up. Plain links, so nothing starts before a click. */
export function SocialButtons({ t, connect, skip = [], or }: { t: (x: string) => string; connect?: boolean; skip?: string[]; or?: boolean }) {
  const list = socialOn().filter((p) => !skip.includes(p)); if (!list.length) return null;
  return <div className="stack-s">{list.map((p) => <a key={p} className="btn social" href={`/auth/${p}${connect ? "?connect=1" : ""}`} rel="nofollow">{MARK[p]}<span>{t(connect ? "Connect" : "Continue with")} {SOCIAL[p]}</span></a>)}
    {or && <p className="or" aria-hidden><span>{t("or")}</span></p>}</div>;
}
export const SOCIAL_NOTE: Record<string, string> = {
  failed: "That didn't work. Please try again, or sign in with your password.", cancelled: "Sign-in was cancelled. You can try again or use your password.",
  off: "This login has been switched off. Ask your school's administrator.", connected: "Connected. You can now sign in with it.", taken: "That account is already connected to another login.",
};
