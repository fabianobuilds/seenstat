// Web addresses as people read them. Pure and safe for the browser.
//   - Internationalised names come as punycode ("xn--bodenacherkchen-9vb.ch"); the page shows them decoded ("bodenacherküchen.ch"), but
//     only when every decoded letter is Latin, so a look-alike address in another script stays visible as what it is.
//   - Long addresses may break only after a dot, a hyphen or a slash (see components/address.tsx), never inside a name and never
//     right before the ending ("schreinerei.ch" stays together).

const BASE = 36;
const T_MIN = 1;
const T_MAX = 26;
const SKEW = 38;
const DAMP = 700;
const INITIAL_BIAS = 72;
const INITIAL_N = 128;

function adapt(delta: number, points: number, first: boolean): number {
  let d = first ? Math.floor(delta / DAMP) : delta >> 1;
  d += Math.floor(d / points);
  let k = 0;
  while (d > ((BASE - T_MIN) * T_MAX) >> 1) {
    d = Math.floor(d / (BASE - T_MIN));
    k += BASE;
  }
  return k + Math.floor(((BASE - T_MIN + 1) * d) / (d + SKEW));
}

function digitOf(code: number): number {
  if (code >= 48 && code <= 57) return code - 22; // 0-9 are 26-35
  if (code >= 65 && code <= 90) return code - 65; // A-Z
  if (code >= 97 && code <= 122) return code - 97; // a-z
  return BASE;
}

/** Decodes the part of a punycode label after "xn--" (RFC 3492). Null when it is not valid punycode. */
export function decodePunycode(input: string): string | null {
  const output: number[] = [];
  const dash = input.lastIndexOf("-");
  const basic = dash < 0 ? 0 : dash;
  for (let j = 0; j < basic; j += 1) {
    const code = input.charCodeAt(j);
    if (code >= 0x80) return null;
    output.push(code);
  }
  let n = INITIAL_N;
  let bias = INITIAL_BIAS;
  let i = 0;
  for (let index = basic > 0 ? basic + 1 : 0; index < input.length; ) {
    const before = i;
    let w = 1;
    for (let k = BASE; ; k += BASE) {
      if (index >= input.length) return null;
      const digit = digitOf(input.charCodeAt(index++));
      if (digit >= BASE) return null;
      i += digit * w;
      const t = k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias;
      if (digit < t) break;
      w *= BASE - t;
      if (w > 0x7fffffff || i > 0x7fffffff) return null;
    }
    const length = output.length + 1;
    bias = adapt(i - before, length, before === 0);
    n += Math.floor(i / length);
    i %= length;
    if (n > 0x10ffff) return null;
    output.splice(i, 0, n);
    i += 1;
  }
  try {
    return String.fromCodePoint(...output);
  } catch {
    return null;
  }
}

const LATIN_LABEL = /^[\p{Script=Latin}\p{N}-]+$/u;

/** "xn--bodenacherkchen-9vb.ch" gives "bodenacherküchen.ch". Labels that do not decode to Latin letters stay as they are. */
export function readableHost(host: string): string {
  if (!host.toLowerCase().includes("xn--")) return host;
  return host
    .split(".")
    .map((label) => {
      if (!/^xn--/i.test(label)) return label;
      const decoded = decodePunycode(label.slice(4).toLowerCase());
      return decoded && LATIN_LABEL.test(decoded) ? decoded : label;
    })
    .join(".");
}

/** An address without https:// with its host made readable: "xn--bcher-kva.ch/shop" gives "bücher.ch/shop". */
export function readableUrlText(text: string): string {
  const slash = text.indexOf("/");
  return slash < 0 ? readableHost(text) : `${readableHost(text.slice(0, slash))}${text.slice(slash)}`;
}

/**
 * Pieces of an address that may be broken after: "brunnhalder-schreinerei.ch/angebot" gives ["brunnhalder-", "schreinerei.ch/",
 * "angebot"]. The last name of the host stays with its ending, so a line never ends in "schreinerei." with "ch" below it.
 */
export function addressPieces(text: string): string[] {
  const slash = text.indexOf("/");
  const host = slash < 0 ? text : text.slice(0, slash);
  const rest = slash < 0 ? "" : text.slice(slash);
  const hostPieces = host.split(/(?<=[.-])/).filter((piece) => piece !== "");
  // Join the ending ("ch") to the name before it ("schreinerei.")
  if (hostPieces.length >= 2 && hostPieces[hostPieces.length - 2]!.endsWith(".")) {
    const ending = hostPieces.pop()!;
    hostPieces[hostPieces.length - 1] += ending;
  }
  const restPieces = rest.split(/(?<=[./-])/).filter((piece) => piece !== "");
  if (hostPieces.length > 0 && restPieces.length > 0 && restPieces[0] === "/") {
    // "schreinerei.ch/" keeps its slash, the path breaks after it
    hostPieces[hostPieces.length - 1] += restPieces.shift()!;
  }
  return [...hostPieces, ...restPieces];
}
