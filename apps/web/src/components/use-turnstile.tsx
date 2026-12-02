"use client";
// Cloudflare Turnstile, rendered explicitly per form. Tokens are single use: reset() after every request.
import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";

type WidgetId = string;
interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      appearance?: "always" | "execute" | "interaction-only";
      callback: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    },
  ) => WidgetId;
  reset: (widgetId: WidgetId) => void;
  remove: (widgetId: WidgetId) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

export function useTurnstile(action: "check" | "waitlist") {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<WidgetId | null>(null);
  const token = useRef<string>("");
  const waiting = useRef<((value: string) => void) | null>(null);
  const [failed, setFailed] = useState(false);

  const render = useCallback(() => {
    if (!container.current || widgetId.current !== null || !window.turnstile || !SITE_KEY) return;
    widgetId.current = window.turnstile.render(container.current, {
      sitekey: SITE_KEY,
      action,
      appearance: "interaction-only",
      callback: (value) => {
        token.current = value;
        setFailed(false);
        waiting.current?.(value);
        waiting.current = null;
      },
      "expired-callback": () => {
        token.current = "";
      },
      "error-callback": () => {
        token.current = "";
        setFailed(true);
      },
    });
  }, [action]);

  // Remove the widget when the form leaves the page (Turnstile warns about widgets whose container is gone)
  useEffect(
    () => () => {
      if (widgetId.current !== null) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    },
    [],
  );

  /** The current token, or waits up to 15 s for the widget to produce one. */
  const getToken = useCallback(async (): Promise<string> => {
    if (token.current) return token.current;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        waiting.current = null;
        resolve("");
      }, 15_000);
      waiting.current = (value) => {
        clearTimeout(timer);
        resolve(value);
      };
    });
  }, []);

  /** A token can be used once: get a fresh one for the next attempt. */
  const reset = useCallback(() => {
    token.current = "";
    if (widgetId.current !== null) window.turnstile?.reset(widgetId.current);
  }, []);

  const widget = (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={render}
      />
      <div ref={container} className="turnstile-slot" />
    </>
  );

  return { widget, getToken, reset, failed, configured: SITE_KEY !== "" };
}
