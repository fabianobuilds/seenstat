// Text for the share images. The image renderer lays out every word on its own and leaves uneven gaps between them
// ("recommend  your"). Lines with non-breaking spaces come out even, so texts are broken into lines here, by a width
// estimate, and each line is set as one piece.

/** Spaces as non-breaking spaces: the renderer then sets the line as one piece. */
export function oneLine(text: string): string {
  return text.replace(/ +/g, " ");
}

/** Average width of a character of Geist, in em, measured on the share image (about 0.51) with a little room. */
export const CHAR_EM = 0.53;

/**
 * Greedy line breaks for a box `width` px wide at `fontSize` px. Breaks only at normal spaces (a non-breaking space keeps
 * two words together). A word longer than a line stays whole on its own line.
 */
export function lines(text: string, width: number, fontSize: number): string[] {
  const max = Math.max(4, Math.floor(width / (fontSize * CHAR_EM)));
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/ +/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > max) {
      out.push(oneLine(line));
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) out.push(oneLine(line));
  return out;
}

/** Width of the text in the example card of the home share image: 1200 - 2 x 64 padding - 520 text column - 56 gap - 2 x 2 border - 2 x 26 padding. */
export const OG_TEXT_WIDTH = 440;
