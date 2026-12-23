import { joinVoiceShortcut } from "../GuildVoiceJoin";
import { voiceJoinRequest } from "../voiceTargets";
import { seatOpen, type Room, type RoomEntry } from "./room";
import { getVoiceState } from "@/stores/voiceState";
import { isBlockedOrIgnored } from "@/stores/relationship";

export function joinRoom(room: Room, entry: RoomEntry) {
  if (room.joined || !room.current()) return;
  const request = voiceJoinRequest(room.id);
  if (!request) return;
  joinVoiceShortcut(() => {
    if (!room.current() || !room.data) return;
    if (entry.seat && (room.data.background !== entry.background || !seatOpen(room.data, entry.seat))) return;
    if (entry.watch) {
      const owner = getVoiceState(room.guild, entry.watch.user_id);
      if (!owner?.self_stream || owner.channel_id !== room.id || owner.session_id !== entry.watch.session_id ||
        isBlockedOrIgnored(owner.user_id)) return;
    }
    const target = request();
    if (target) return { ...target, room: entry };
  });
}
