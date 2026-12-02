// Field rules of the waitlist, shared by the form (checks before sending) and the server (the authority).

export const WAITLIST_MESSAGES = {
  email: "Please enter a valid email address.",
  agency: "Please enter the name of your agency (up to 120 characters).",
  clients: "Please enter the number of clients as a whole number.",
  website: "Please enter a website like example.com, or leave it empty.",
} as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;

export function cleanEmail(value: unknown): string | null {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email && email.length <= 254 && EMAIL.test(email) ? email : null;
}

export function cleanAgency(value: unknown): string | null {
  const agency = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return agency && agency.length <= 120 ? agency : null;
}

export function cleanClients(value: unknown): number | null {
  const raw = typeof value === "string" ? value.trim() : value;
  const clients = typeof raw === "number" ? raw : typeof raw === "string" && raw ? Number(raw) : NaN;
  return Number.isInteger(clients) && clients >= 0 && clients <= 100_000 ? clients : null;
}
