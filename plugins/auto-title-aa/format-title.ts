const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const WIDE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Script=Yi}\p{Emoji_Presentation}⺀-〾㈀-㏿︰-﹯！-｠￠-￦]/u;

export const TARGET_WIDTH = 40;
export const MAX_WIDTH = 48;

export function titleWidth(text: string): number {
  let width = 0;
  for (const { segment } of segmenter.segment(text)) width += WIDE.test(segment) ? 2 : 1;
  return width;
}

// Do not clip model output here. A rewrite needs the whole draft.
export function formatTitle(text: string): string {
  return text.replace(/[^\p{L}\p{M}\p{N} ./_+-]+/gu, " ").replace(/\s+/gu, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");
}

export function incomplete(title: string): boolean {
  return /\s(?:а|и|или|но|для|до|из|от|к|ко|на|по|при|про|с|со|в|во|о|об|под|за|без|через|чтобы|как|что|and|or|the|to|in|of|for|with|on|from|into)$/u.test(title);
}

export function placeholder(title: string): boolean {
  return title === "Новый тред" || title === "New thread";
}

export function firstTitle(task: string): string {
  const opening = formatTitle(task.split(/[.!?]\s/u, 1)[0] ?? "");
  if (opening && titleWidth(opening) <= TARGET_WIDTH && !incomplete(opening)) return opening;
  return /\p{Script=Cyrillic}/u.test(task) ? "Новый тред" : "New thread";
}
