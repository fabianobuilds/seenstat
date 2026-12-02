import { after, NextResponse } from "next/server";
import { NO_STORE, readJson } from "@/lib/http";
import { runCheckJob } from "@/lib/job";
import { startCheck } from "@/lib/start-check";

// The check runs in the background after the response; the function may live up to 300 s.
export const maxDuration = 300;

export async function POST(request: Request) {
  const body = await readJson(request);
  const result = await startCheck(body, request.headers, {
    schedule: (id) => after(() => runCheckJob(id)),
  });
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}
