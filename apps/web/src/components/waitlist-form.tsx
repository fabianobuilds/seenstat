"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type SubmitEvent, useState } from "react";
import { WAITLIST_MESSAGES, cleanAgency, cleanClients, cleanEmail } from "@/lib/waitlist-rules";
import { useTurnstile } from "./use-turnstile";

type Field = "email" | "agency" | "clients" | "website";

export function WaitlistForm() {
  const router = useRouter();
  const { widget, getToken, reset, failed, configured } = useTurnstile("waitlist");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Partial<Record<Field, string>>>({});

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    // Same rules as the server, so an incomplete form is not sent at all
    const local: Partial<Record<Field, string>> = {};
    if (cleanEmail(data.get("email")) === null) local.email = WAITLIST_MESSAGES.email;
    if (cleanAgency(data.get("agency")) === null) local.agency = WAITLIST_MESSAGES.agency;
    if (cleanClients(data.get("clients")) === null) local.clients = WAITLIST_MESSAGES.clients;
    if (Object.keys(local).length > 0) {
      setFields(local);
      setError("Please check the highlighted fields.");
      return;
    }
    setBusy(true);
    setError(null);
    setFields({});
    let navigating = false;
    try {
      const turnstileToken = await getToken();
      if (!turnstileToken) {
        setError("We could not verify that you are a person. Please reload the page and try again.");
        return;
      }
      const response = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: data.get("email"),
          agency: data.get("agency"),
          clients: data.get("clients"),
          website: data.get("website"),
          turnstileToken,
        }),
      });
      const answer = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        fields?: Partial<Record<Field, string>>;
      };
      if (response.ok && answer.ok) {
        navigating = true;
        router.push("/waitlist/thanks");
        return;
      }
      setFields(answer.fields ?? {});
      setError(answer.message ?? "Something went wrong. Please try again.");
    } catch {
      setError("The connection failed. Please try again.");
    } finally {
      if (!navigating) {
        reset();
        setBusy(false);
      }
    }
  }

  const describe = (field: Field) => (fields[field] ? `${field}-error` : undefined);

  return (
    <form className="waitlist-form" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="email">Work email</label>
        <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} aria-invalid={fields.email ? true : undefined} aria-describedby={describe("email")} />
        {fields.email && (
          <span className="field-error" id="email-error">
            {fields.email}
          </span>
        )}
      </div>
      <div className="field">
        <label htmlFor="agency">Agency name</label>
        <input id="agency" name="agency" type="text" autoComplete="organization" required maxLength={120} aria-invalid={fields.agency ? true : undefined} aria-describedby={describe("agency")} />
        {fields.agency && (
          <span className="field-error" id="agency-error">
            {fields.agency}
          </span>
        )}
      </div>
      <div className="field">
        <label htmlFor="clients">Number of clients</label>
        <span className="hint" id="clients-hint">
          Roughly how many clients you would track.
        </span>
        <input id="clients" name="clients" type="number" inputMode="numeric" min={0} max={100000} step={1} required aria-invalid={fields.clients ? true : undefined} aria-describedby={fields.clients ? "clients-error" : "clients-hint"} />
        {fields.clients && (
          <span className="field-error" id="clients-error">
            {fields.clients}
          </span>
        )}
      </div>
      <div className="field">
        <label htmlFor="website">Agency website</label>
        <span className="hint" id="website-hint">
          Optional
        </span>
        <input
          id="website"
          name="website"
          type="text"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="youragency.com"
          maxLength={2048}
          aria-invalid={fields.website ? true : undefined}
          aria-describedby={fields.website ? "website-error" : "website-hint"}
        />
        {fields.website && (
          <span className="field-error" id="website-error">
            {fields.website}
          </span>
        )}
      </div>
      {widget}
      <button className="button form-submit" type="submit" disabled={busy || !configured}>
        {busy ? "Sending" : "Join the waitlist"}
      </button>
      {!configured && <p className="form-error">Bot protection is not configured, so the form cannot be sent.</p>}
      {failed && <p className="form-error">The verification could not load. Please reload the page.</p>}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <p className="fine after-form">
        We use your details only to tell you when the agency plan opens. No payment, no obligation. See our{" "}
        <Link href="/privacy">privacy notice</Link>.
      </p>
    </form>
  );
}
