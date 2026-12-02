// Fakes for tests: a fetch that answers like OpenRouter and like a homepage. Not exported from the package.

export const TEST_KEY = "sk-or-v1-" + "testtesttesttesttesttesttesttesttesttesttesttesttesttest1234";

export const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export function completion(text: string, options: { model?: string; cost?: number | null; citations?: string[]; annotations?: string[] } = {}) {
  return {
    id: "gen-test",
    model: options.model ?? "test/model",
    choices: [
      {
        message: {
          role: "assistant",
          content: text,
          annotations: (options.annotations ?? []).map((url) => ({ type: "url_citation", url_citation: { url, title: null } })),
        },
        finish_reason: "stop",
      },
    ],
    ...(options.citations ? { citations: options.citations } : {}),
    usage: { prompt_tokens: 100, completion_tokens: 200, ...(options.cost === null ? {} : { cost: options.cost ?? 0.01 }) },
  };
}

export interface ChatCall {
  model: string;
  prompt: string;
  plugins: unknown;
  body: Record<string, unknown>;
}

/**
 * A fake fetch. Homepage requests get `homepage` (HTML) or 404; chat requests go to `chat`, which returns a Response.
 * /robots.txt gets `robots` as plain text, or that status when it is a number; without `robots` it gets the homepage like any
 * other address (a site that answers everything with its homepage: robots unknown). Every chat call is recorded.
 */
export function fakeFetch(options: { homepage?: string | null; robots?: string | number; chat: (call: ChatCall) => Response | Promise<Response> }) {
  const calls: ChatCall[] = [];
  const pages: string[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith("/chat/completions")) {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const messages = body.messages as Array<{ content: string }>;
      const call: ChatCall = { model: String(body.model), prompt: messages[0]?.content ?? "", plugins: body.plugins, body };
      calls.push(call);
      return options.chat(call);
    }
    pages.push(url);
    if (url.endsWith("/robots.txt") && options.robots !== undefined) {
      return typeof options.robots === "number" ? new Response("", { status: options.robots }) : new Response(options.robots, { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    if (options.homepage === null || options.homepage === undefined) return new Response("not found", { status: 404 });
    return new Response(options.homepage, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }) as typeof fetch;
  return { fetch: fn, calls, pages };
}

/** The provider-name call after the answers: it is the only one that asks for structured output. */
export const isNamesCall = (call: ChatCall) => call.body.response_format !== undefined || call.prompt.includes('<answer id="');

/** The answers of a names prompt: id, question and text, as names.ts wrote them. */
export function namesItems(prompt: string): Array<{ id: number; question: string; text: string }> {
  const out: Array<{ id: number; question: string; text: string }> = [];
  for (const m of prompt.matchAll(/<answer id="(\d+)">\n<question>([\s\S]*?)<\/question>\n<text>\n([\s\S]*?)\n<\/text>/g)) {
    out.push({ id: Number(m[1]), question: m[2] ?? "", text: m[3] ?? "" });
  }
  return out;
}

/** A reply to the names call: `pick` gives the providers for each answer text. */
export function namesReply(call: ChatCall, pick: (text: string, question: string) => Array<{ name: string; domain?: string; own?: boolean }>, cost = 0.001) {
  const answers = namesItems(call.prompt).map((item) => ({ id: item.id, providers: pick(item.text, item.question).map((p) => ({ name: p.name, domain: p.domain ?? "", own: p.own ?? false })) }));
  return jsonResponse(completion(JSON.stringify({ answers }), { cost }));
}
