// The planned agency plan, said the same way on the home page, the waitlist and the result page.
// Every number comes from AGENCY_PLAN in limits.ts: change prices and scope only there.
import { joinList } from "./format";
import { AGENCY_PLAN } from "./limits";

const plan = AGENCY_PLAN;

export const AGENCY_FEATURES: readonly string[] = [
  `For each client up to ${plan.questionsPerClient} questions of your own, asked ${plan.frequency} to ChatGPT, Claude, Gemini and Perplexity`,
  "The competitors you choose, followed in every check",
  "The history over time, so you and your client see what changed",
  `A monthly report as PDF with your own logo, in ${joinList(plan.reportLanguages)}`,
];

// "$49" for USD, "CHF 49" for francs: the way each currency is usually written in English.
const money = (amount: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: plan.currency, maximumFractionDigits: 0 }).format(amount);

/** What the plan costs per month for a number of clients. */
export function agencyMonthly(clients: number): number {
  return plan.basePerMonth + plan.perClientPerMonth * clients;
}

export const AGENCY_PRICE = `${plan.status === "planned" ? "Planned price" : "Price"}: ${money(plan.basePerMonth)} per month, plus ${money(plan.perClientPerMonth)} per client per month. For 10 clients that is ${money(agencyMonthly(10))} per month.`;

export const AGENCY_STATUS = "Planned: we are building it now and open it to the waitlist first.";

export const CLIENT_LIST_PROMISE = "We never contact your clients and never use your client list for anything else.";
