import type { Metadata } from "next";
import Link from "next/link";
import { RESULT_KEEP_DAYS } from "@/lib/limits";

export const metadata: Metadata = { title: "Not found", robots: { index: false, follow: false } };

export default function NotFound() {
  return (
    <section className="container page-single narrow">
      <h1>Not found</h1>
      <p className="lead">
        This page or check does not exist. Results are deleted {RESULT_KEEP_DAYS} days after the check.
      </p>
      <p>
        <Link className="button" href="/">
          Run a free check
        </Link>
      </p>
    </section>
  );
}
