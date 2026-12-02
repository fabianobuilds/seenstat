import type { Metadata } from "next";
import { WaitlistForm } from "@/components/waitlist-form";
import { AGENCY_FEATURES, AGENCY_PRICE, AGENCY_STATUS, CLIENT_LIST_PROMISE } from "@/lib/agency";

export const metadata: Metadata = {
  title: "Waitlist for agencies",
  description: "Follow the AI visibility of all your clients. Join the waitlist for the agency plan of Seenstat.",
};

export default function WaitlistPage() {
  return (
    <section className="container page-split">
      <div className="page-split-text">
        <h1>Seenstat for agencies</h1>
        <p className="lead">
          Follow the AI visibility of all your clients over time, see which competitors the AIs prefer, and show your clients
          where they stand. {AGENCY_STATUS}
        </p>
        <h2 className="small-heading">What the plan includes</h2>
        <ul className="feature-list">
          {AGENCY_FEATURES.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
        <p className="muted">{AGENCY_PRICE}</p>
        <h2 className="small-heading">Your client list stays yours</h2>
        <p className="muted">
          {CLIENT_LIST_PROMISE} We only use your details to tell you when the plan opens.
        </p>
      </div>
      <div className="card page-split-form">
        <h2 className="small-heading">Join the waitlist</h2>
        <WaitlistForm />
      </div>
    </section>
  );
}
