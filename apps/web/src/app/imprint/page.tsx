import type { Metadata } from "next";
import Link from "next/link";
import { DraftBanner } from "@/components/draft-banner";
import { OPERATOR } from "@/lib/operator";

export const metadata: Metadata = { title: "Imprint", robots: { index: false, follow: true } };

export default function ImprintPage() {
  return (
    <section className="container narrow legal">
      <DraftBanner />
      <h1>Imprint</h1>
      <h2>Operator</h2>
      <p>
        {OPERATOR.name}
        <br />
        {OPERATOR.street}
        <br />
        {OPERATOR.city}
        <br />
        {OPERATOR.country}
      </p>
      <h2>Contact</h2>
      <p>Email: {OPERATOR.email}</p>
      <h2>Register</h2>
      <p>
        {OPERATOR.register}
        <br />
        UID: {OPERATOR.uid}
      </p>
      <h2>About the results</h2>
      <p>
        A check shows what AI assistants answered to a set of questions at the time of the check. These answers come from
        third party AI systems. They are not our statements about any company, and they can change from one day to the next.
      </p>
      <h2>Liability</h2>
      <p>
        We prepare the content of this site with care but cannot guarantee that it is complete, correct and up to date. We are
        not responsible for the content of external websites named in a result or linked from this site.
      </p>
      <h2>Privacy</h2>
      <p>
        How we handle data is described in the <Link href="/privacy">privacy notice</Link>.
      </p>
    </section>
  );
}
