// The stored example of the home page as a result page (/example): the real free check in example-result.json, shown with the
// same view as /check/<id>, without the database.
import type { CheckResult } from "@seenstat/core";
import exampleResult from "./example-result.json";
import { type CheckView, toCheckView } from "./view";

export const EXAMPLE_RESULT = exampleResult as unknown as CheckResult;

export function exampleView(result: CheckResult = EXAMPLE_RESULT): CheckView {
  return toCheckView({
    id: "example",
    domain: result.input.domain,
    status: "done",
    input: { fake: false, country: result.input.country },
    result,
    progress: null,
    error: null,
    created_at: result.startedAt,
    finished_at: result.finishedAt,
  });
}
