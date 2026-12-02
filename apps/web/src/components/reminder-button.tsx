"use client";
import { useState } from "react";
import { reminderIcs } from "@/lib/reminder";

/** The name of the calendar file, as it lands in the downloads folder. */
export const reminderFileName = (domain: string) => `check-${domain.replace(/[^a-z0-9.-]+/gi, "-")}-again.ics`;

/** After saving: where the file is and what to do with it. */
export const savedText = (domain: string) =>
  `Saved as ${reminderFileName(domain)} in your downloads folder. Open that file to add the reminder to your calendar.`;

/** Saves a calendar file with a reminder for the day a new free check of this website is possible. */
export function ReminderButton({ id, domain, from, last }: { id: string; domain: string; from: string; last?: string }) {
  const [saved, setSaved] = useState(false);

  function save() {
    const text = reminderIcs({
      id,
      domain,
      from,
      last,
      resultUrl: `${window.location.origin}${window.location.pathname}`,
      siteUrl: `${window.location.origin}/`,
    });
    const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = reminderFileName(domain);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSaved(true);
  }

  return (
    <>
      <button type="button" className="button-secondary" onClick={save}>
        Add a reminder to your calendar
      </button>
      <span className="fine" role="status" aria-live="polite">
        {saved ? savedText(domain) : ""}
      </span>
    </>
  );
}
