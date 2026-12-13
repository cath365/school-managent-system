"use client";
import { useEffect, useState } from "react";
export function TzInput() {
  const [tz, set] = useState("UTC");
  useEffect(() => set(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"), []);
  return <input type="hidden" name="tz" value={tz} />;
}
