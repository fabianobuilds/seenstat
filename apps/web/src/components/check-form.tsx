"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type SubmitEvent, useState } from "react";
import { CACHE_DAYS } from "@/lib/limits";
import { MARKETS } from "@/lib/markets";
import { useTurnstile } from "./use-turnstile";

interface ApiAnswer {
  id?: string;
  cached?: boolean;
  error?: string;
  message?: string;
  waitlist?: string;
}

/** Next to the button, before anyone starts a check: who sees the result. */
export const PUBLIC_NOTE = `The result is public: anyone with its link, and anyone who checks the same website within ${CACHE_DAYS} days, sees it.`;

export function CheckForm() {
  const router = useRouter();
  const { widget, getToken, reset, failed, configured } = useTurnstile("check");
  const [domain, setDomain] = useState("");
  const [country, setCountry] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; waitlist: boolean; field?: boolean } | null>(null);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!domain.trim()) {
      setError({ message: "Please enter your website, for example yourcompany.com.", waitlist: false, field: true });
      return;
    }
    setBusy(true);
    setError(null);
    let navigating = false;
    try {
      const turnstileToken = await getToken();
      if (!turnstileToken) {
        setError({ message: "We could not verify that you are a person. Please reload the page and try again.", waitlist: false });
        return;
      }
      const response = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain, country, turnstileToken }),
      });
      const answer = (await response.json().catch(() => ({}))) as ApiAnswer;
      if (response.ok && answer.id) {
        navigating = true;
        // A stored result of the last 30 days: the page says so on top
        router.push(`/check/${answer.id}${answer.cached ? "?earlier=1" : ""}`);
        return;
      }
      setError({
        message: answer.message ?? "Something went wrong. Please try again.",
        waitlist: Boolean(answer.waitlist),
        field: answer.error === "invalid_domain",
      });
    } catch {
      setError({ message: "The connection failed. Please try again.", waitlist: false });
    } finally {
      if (!navigating) {
        reset();
        setBusy(false);
      }
    }
  }

  return (
    <form className="check-form" onSubmit={submit} noValidate>
      <label htmlFor="domain" className="sr-only">
        Your website
      </label>
      <div className="check-grid">
        <span className="prompt-field">
          <span className="prompt" aria-hidden="true">
            &gt;
          </span>
          <input
            id="domain"
            name="domain"
            type="text"
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="yourcompany.com"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            aria-invalid={error?.field ? true : undefined}
            aria-describedby={error ? "check-error" : undefined}
            maxLength={2048}
          />
        </span>
        {/* Before the button in the page order: on a phone the country is chosen before the check starts */}
        <div className="market-row">
          <label htmlFor="country">Country of your customers</label>
          <span className="select-wrap">
            <select id="country" name="country" value={country} onChange={(e) => setCountry(e.target.value)}>
              {MARKETS.map((market) => (
                <option key={market.code || "auto"} value={market.code}>
                  {market.label}
                </option>
              ))}
            </select>
          </span>
        </div>
        <button className="button" type="submit" disabled={busy || !configured}>
          {busy ? "Starting the check" : "Check my website"}
        </button>
      </div>
      <p className="fine form-public">{PUBLIC_NOTE}</p>
      {widget}
      {!configured && <p className="form-error">Bot protection is not configured, so checks cannot start.</p>}
      {failed && <p className="form-error">The verification could not load. Please reload the page.</p>}
      {error && (
        <p className="form-error" id="check-error" role="alert">
          {error.message}
        </p>
      )}
      {error?.waitlist && (
        <p className="fine">
          Checking many websites for clients? <Link href="/waitlist">See the plan for agencies</Link>.
        </p>
      )}
    </form>
  );
}
