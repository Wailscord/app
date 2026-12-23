import type { VoiceState } from "@/discord/types";

export function automaticFocus(states: VoiceState[], streams: VoiceState[], me: string | null, watching?: { ownerId: string; sessionId: string } | null) {
  const stream = watching && streams.find((s) => s.user_id === watching.ownerId && s.session_id === watching.sessionId);
  if (stream) return { state: stream, stream: true };
  let camera: VoiceState | undefined;
  for (const state of states) {
    if (!state.self_video) continue;
    if (camera) {
      camera = undefined;
      break;
    }
    camera = state;
  }
  const state = camera ?? states.find((s) => s.user_id !== me) ?? states[0];
  if (state) return { state, stream: false };
}

const GAP = 8;
const MIN_WIDTH = 128;
const FIT_LIMIT = 25;

export function callTileWidth(count: number, width: number, height: number) {
  if (count <= 0 || width <= 0 || height <= 0) return 0;

  let tileWidth = Math.min(width, MIN_WIDTH);
  const scroll = count > FIT_LIMIT;
  const target = scroll ? FIT_LIMIT + 1 : count;
  for (let columns = 1; columns <= target; columns++) {
    const across = Math.floor((width - (columns - 1) * GAP) / columns);
    if (across < tileWidth) break;
    const rows = Math.ceil(target / columns);
    const fullRows = scroll ? rows - 1 : rows;
    if (!fullRows) return across + 1;
    const available = height - (fullRows - 1) * GAP;
    const limit = available * 16 / (fullRows * 9);
    const candidate = scroll ? Math.min(across + 1, Math.ceil(limit)) : Math.min(across, Math.floor(limit));
    tileWidth = Math.max(tileWidth, candidate);
  }

  return tileWidth;
}
