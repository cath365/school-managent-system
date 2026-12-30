import type { ReactNode } from "react";
/** Sending the money yourself and typing in its number: folded away when the school can pay on the page. */
export const ByHand = ({ fold, label, children }: { fold: boolean; label: string; children: ReactNode }) => (fold ? <details className="by-hand"><summary>{label}</summary>{children}</details> : <>{children}</>);
