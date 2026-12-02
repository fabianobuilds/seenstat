// Small helpers for the API routes.

/** Parses a JSON body of at most maxBytes. Returns undefined for anything else. */
export async function readJson(request: Request, maxBytes = 10_000): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return undefined;
  let text: string;
  try {
    text = await request.text();
  } catch {
    return undefined;
  }
  if (text.length > maxBytes) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export interface ApiResult {
  status: number;
  body: Record<string, unknown>;
}

export const NO_STORE = { "Cache-Control": "no-store" };
