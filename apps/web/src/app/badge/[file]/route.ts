import { badgeRedirect, badgeResponse } from "@/lib/badge";

/** The badge for READMEs and other websites: /badge/<domain>.svg, and its stable link /badge/<domain> (lib/badge.ts). */
export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  return file.endsWith(".svg") ? badgeResponse(file) : badgeRedirect(file);
}
