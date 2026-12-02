// The operator of this installation, as plain text for the imprint and the privacy notice only. No links.
// Set by environment variables, so every self-hosted copy shows its own operator and the code names nobody.
const missing = "Not configured";

function value(name: string): string {
  const raw = process.env[name]?.trim();
  return raw ? raw : missing;
}

export const OPERATOR = {
  name: value("OPERATOR_NAME"),
  street: value("OPERATOR_STREET"),
  city: value("OPERATOR_CITY"),
  country: value("OPERATOR_COUNTRY"),
  register: value("OPERATOR_REGISTER"),
  uid: value("OPERATOR_UID"),
  email: value("OPERATOR_EMAIL"),
} as const;

/** True when every imprint field is set. Production must not run with placeholders. */
export function operatorConfigured(): boolean {
  return Object.values(OPERATOR).every((v) => v !== missing);
}

/** Where the database runs, for the privacy notice. DATA_REGION, default "EU (Frankfurt)". */
export function dataRegion(): string {
  return process.env.DATA_REGION?.trim() || "EU (Frankfurt)";
}

/** The operator's address for "Report this result", only when it is set and looks like an email address. */
export function reportEmail(): string | null {
  const raw = process.env.OPERATOR_EMAIL?.trim() ?? "";
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(raw) ? raw : null;
}
