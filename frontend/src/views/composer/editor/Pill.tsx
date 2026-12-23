import { useEffect } from "react";
import { showToast } from "@/extensions/registry";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { canInsertSoundmoji, useSoundmojiPlayback } from "@/views/expression/soundmoji";
import { emojiImageURL } from "@/markdown";
import { useChannel, useMember, useRole, useUser } from "@/stores";
import { emojiURL, intToHex, displayName } from "@/utils";
import { t } from "@/i18n";
import { GameMention } from "@/markdown/GameMention";
import { fullTimestamp, TIMESTAMP_STYLES } from "@/utils/dates";
import { openTimestampEditor, useTimestampEditor } from "../TimestampEditor";
import type { InlineToken } from "./tokens";

function UserPill({ id, guildId }: { id: string; guildId: string | null }) {
  const user = useUser(id);
  const member = useMember(guildId, id);
  return <span className="mentionPill">{user == null ? `<@${id}>` : `@${displayName(user, member)}`}</span>;
}

function RolePill({ id, guildId }: { id: string; guildId: string | null }) {
  const role = useRole(guildId, id);
  if (role == null) return <span>@{t("YV4F/n")}</span>;
  const color = intToHex(role.color);
  const style = color == null ? undefined : { color, backgroundColor: `color-mix(in srgb, ${color} 10%, transparent)` };
  return (
    <span className="mentionPill" style={style}>
      @{role.name}
    </span>
  );
}

function ChannelPill({ id }: { id: string }) {
  const channel = useChannel(id);
  return <span className="mentionPill">#{channel?.name ?? t("zLZPmk").toLowerCase()}</span>;
}

function SoundPill({ sound, channelId }: Extract<InlineToken, { kind: "soundboard" }>) {
  const { playing, play, stop, error } = useSoundmojiPlayback();
  const active = playing === sound.sound_id;
  useEffect(() => {
    if (error) showToast(error, { kind: "error" });
  }, [error]);
  return (
    <button type="button" className="mentionPill soundmojiPill" data-sound-id={sound.sound_id}
      aria-label={t("tuMUJ2", { emojiName: sound.emoji_name ?? "", soundName: sound.name })} aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={() => {
        if (active) stop();
        else if (canInsertSoundmoji(channelId, sound)) play(sound);
      }}>
      {(sound.emoji_id || sound.emoji_name) && <AccessoryEmoji emoji={{ id: sound.emoji_id ?? null, name: sound.emoji_name ?? sound.name }} size={16} />}
      {sound.name}
    </button>
  );
}

function TimestampPill({ timestamp, format, replace }: Omit<Extract<InlineToken, { kind: "timestamp" }>, "kind"> & { replace?: (text: string) => void }) {
  const editable = useTimestampEditor();
  const date = new Date(Number(timestamp) * 1000);
  const label = (TIMESTAMP_STYLES[format ?? "f"] ?? TIMESTAMP_STYLES.f)(date);
  if (!editable || !replace) return <span className="contentTimestamp">{label}</span>;
  return <button type="button" className="contentTimestamp timestampPill" aria-haspopup="dialog" aria-label={t("YdICLA", { date: fullTimestamp(date) })}
    onMouseDown={(event) => event.preventDefault()} onKeyDown={(event) => event.stopPropagation()}
    onClick={() => openTimestampEditor({ timestamp, format, inserting: false, onSave: replace })}>{label}</button>;
}

export function Pill({ token, guildId, replace }: { token: InlineToken; guildId: string | null; replace?: (text: string) => void }) {
  switch (token.kind) {
    case "user":
      return <UserPill id={token.id} guildId={guildId} />;
    case "role":
      return <RolePill id={token.id} guildId={guildId} />;
    case "channel":
      return <ChannelPill id={token.id} />;
    case "game":
      return <GameMention gameId={token.id} inert />;
    case "timestamp":
      return <TimestampPill timestamp={token.timestamp} format={token.format} replace={replace} />;
    case "textMention":
      return <span className="mentionPill">{token.text}</span>;
    case "soundboard":
      return <SoundPill key={`${token.channelId}:${token.sound.sound_id}`} {...token} />;
    case "customEmoji":
      return <img className="emoji" src={emojiURL(token.id, token.animated)} alt={`:${token.name}:`} draggable={false} />;
    case "emoji":
      return <img className="emoji" src={emojiImageURL(token.surrogate)} alt={token.name} draggable={false} />;
  }
}
