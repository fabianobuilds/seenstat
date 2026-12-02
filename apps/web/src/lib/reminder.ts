// A calendar reminder (iCalendar, RFC 5545) for the day a new free check of a website is possible. Pure, built in the browser.

/** Escapes text for an iCalendar value: backslash, semicolon, comma and line breaks. */
function icsText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

const day = (date: Date) =>
  `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}${String(date.getUTCDate()).padStart(2, "0")}`;

const stamp = (date: Date) => `${date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`;

/**
 * An all-day event on the day of `from` (UTC): "Check example.com again with Seenstat", with the link to the last result and,
 * when given, the number to compare (`last`: "2 December 2026: named in 3 of 12 answers to the general questions"), so nobody
 * has to write it down (round 8).
 */
export function reminderIcs(args: { domain: string; from: string; resultUrl: string; siteUrl: string; id: string; last?: string; now?: Date }): string {
  const start = new Date(args.from);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Seenstat//Reminder//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${icsText(args.id)}-reminder@seenstat`,
    `DTSTAMP:${stamp(args.now ?? new Date())}`,
    `DTSTART;VALUE=DATE:${day(start)}`,
    `DTEND;VALUE=DATE:${day(end)}`,
    `SUMMARY:${icsText(`Check ${args.domain} again with Seenstat`)}`,
    `DESCRIPTION:${icsText(
      `A new free check of ${args.domain} is possible from today: ${args.siteUrl}.${args.last ? ` Last time (${args.last}). Compare that number with the new check.` : ""} Last result: ${args.resultUrl}`,
    )}`,
    `URL:${args.siteUrl}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.join("\r\n")}\r\n`;
}
