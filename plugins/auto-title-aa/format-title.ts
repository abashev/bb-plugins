const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const WIDE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Script=Yi}\p{Emoji_Presentation}⺀-〾㈀-㏿︰-﹯！-｠￠-￦]/u;

const sentences = new Intl.Segmenter("und", { granularity: "sentence" });
const FULL_STOP = /[.。．｡]$/u;
export const MAX_CHARACTERS = 40;
export const PLACEHOLDER = "New thread";

// BB applies a separate display-width limit after the final stop is removed.
export const MAX_WIDTH = 48;

export function titleWidth(text: string): number {
  let width = 0;
  for (const { segment } of segmenter.segment(text)) width += WIDE.test(segment) ? 2 : 1;
  return width;
}

export function characterCount(text: string): number {
  return Array.from(segmenter.segment(text)).length;
}

export function fitsTitle(title: string): boolean {
  return characterCount(title) < MAX_CHARACTERS && titleWidth(title) <= MAX_WIDTH;
}

export function sentenceTitle(draft: string): string | null {
  const sentence = draft.trim();
  if (!FULL_STOP.test(sentence) || characterCount(sentence) > MAX_CHARACTERS) return null;
  const title = sentence.slice(0, -1).trimEnd();
  if (FULL_STOP.test(title) || title.endsWith("…") || !/[\p{L}\p{N}]/u.test(title) || /[\r\n]/u.test(title)) return null;
  return titleWidth(title) <= MAX_WIDTH ? title : null;
}

export function firstTitle(task: string): string {
  const opening = sentences.segment(task).containing(0)?.segment;
  return opening ? sentenceTitle(opening) ?? PLACEHOLDER : PLACEHOLDER;
}
