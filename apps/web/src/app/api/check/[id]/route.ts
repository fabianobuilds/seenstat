import { NextResponse } from "next/server";
import { getCheck } from "@/lib/checks";
import { NO_STORE } from "@/lib/http";
import { toCheckView } from "@/lib/view";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const row = await getCheck(id);
  if (!row) return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  return NextResponse.json(toCheckView(row), { headers: NO_STORE });
}
