import type { ClipEdits } from "./editing";

export function clipFrames(timestamps: number[], edits: ClipEdits) {
  const start = edits.startMs / 1000, end = edits.endMs / 1000;
  const frames: { source: number; atUs: number }[] = [];
  for (const source of timestamps.sort((a, b) => a - b)) {
    if (source < start || source >= end) continue;
    if (source === frames.at(-1)?.source) throw new Error("Duplicate clip timestamp.");
    frames.push({ source, atUs: frames.length ? Math.round(source * 1e6) : edits.startMs * 1000 });
  }
  if (!frames.length) throw new Error("No recorded frames in this selection.");

  const cuts = new Set<number>();
  for (const track of edits.tracks) {
    for (const ms of [track.startMs, track.endMs]) {
      if (ms > edits.startMs && ms < edits.endMs) cuts.add(ms * 1000);
    }
  }
  let i = 0;
  for (const atUs of Array.from(cuts).sort((a, b) => a - b)) {
    while (i + 1 < frames.length && frames[i + 1].atUs <= atUs) i++;
    if (frames[i].atUs !== atUs) frames.splice(i + 1, 0, { source: frames[i].source, atUs });
  }
  return frames;
}
