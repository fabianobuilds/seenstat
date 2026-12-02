import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Thank you", robots: { index: false, follow: false } };

// The same page whether the address was new or already on the list: nobody can find out who signed up.
export default function ThanksPage() {
  return (
    <section className="container page-single narrow">
      <h1>Thank you, you are on the list</h1>
      <p className="lead">We will send you one email when the agency plan opens. Nothing else.</p>
      <p>Until then, you can run a free check of any website.</p>
      <p>
        <Link className="button" href="/">
          Run a free check
        </Link>
      </p>
    </section>
  );
}
