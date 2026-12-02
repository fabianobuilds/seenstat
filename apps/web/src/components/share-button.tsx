"use client";
import { useState } from "react";

/** Copies the address of this page, without query parameters such as ?earlier=1 (the link is for others). */
export function ShareButton({ label = "Copy link" }: { label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}`);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <>
      <button type="button" className="button-secondary" onClick={copy}>
        {label}
      </button>
      <span className="fine" role="status" aria-live="polite">
        {state === "copied" ? "Copied." : state === "failed" ? "Copy failed. Use the address bar." : ""}
      </span>
    </>
  );
}
