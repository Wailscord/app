import type { VoiceState } from "@/discord/types";
import type { PictureFocus } from "../pictureSource";

export interface DetachedTarget {
  channelId: string;
  tile?: PictureFocus;
}

export function windowKey({ channelId, tile }: DetachedTarget) {
  if (!tile) return "DISCORD_CHANNEL_CALL_POPOUT";
  return `DISCORD_CALL_TILE_POPOUT_${channelId}_${tile.stream ? "stream:" : ""}${tile.user_id}`;
}

export function matchesTile(tile: PictureFocus, state: VoiceState) {
  return !!tile.session_id && tile.session_id === state.session_id && tile.user_id === state.user_id && (!tile.stream || !!state.self_stream);
}

export function detached(entries: readonly DetachedTarget[], channel: string, state?: VoiceState, stream = false) {
  return entries.some(({ channelId, tile }) => channel === channelId && (state ?
    tile && tile.stream === stream && matchesTile(tile, state) : !tile));
}
