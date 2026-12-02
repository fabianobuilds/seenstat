import { NextResponse } from "next/server";
import { NO_STORE, readJson } from "@/lib/http";
import { startWaitlist } from "@/lib/waitlist";

export async function POST(request: Request) {
  const body = await readJson(request);
  const result = await startWaitlist(body, request.headers);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}
