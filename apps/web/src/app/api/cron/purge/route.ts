import { NextResponse } from "next/server";
import { runPurge } from "@/lib/cron";
import { NO_STORE } from "@/lib/http";

// Daily clean up (vercel.json): results after 90 days, hashed IP addresses after 2 days.
export async function GET(request: Request) {
  const result = await runPurge(request.headers);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}
