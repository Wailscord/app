import type { TokenRange } from "./tokens";

const words = new Intl.Segmenter(undefined, { granularity: "word" });

export function spellingTarget(value: string, offset: number, selection: [number, number], pills: readonly TokenRange[]) {
  const [a, b] = selection;
  const parts = words.segment(value);
  let part = parts.containing(offset);
  if (!part?.isWordLike && offset > 0) part = parts.containing(offset - 1);
  if (!part?.isWordLike || !/\p{L}/u.test(part.segment)) return;
  const { index: start, segment: word } = part;
  const end = start + word.length;
  if (a !== b && (a !== start || b !== end)) return;
  if (word.length > 256 || new TextEncoder().encode(word).length > 256) return;
  if (pills.some((pill) => pill.start < end && pill.end > start)) return;
  return { word, start, end };
}

export function* learnedRanges(text: string, learned: ReadonlySet<string>) {
  for (const { index, segment, isWordLike } of words.segment(text)) {
    if (isWordLike && learned.has(segment.toLocaleLowerCase())) yield { start: index, end: index + segment.length };
  }
}
