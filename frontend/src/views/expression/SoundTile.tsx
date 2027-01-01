import { useEffect, useState, type MouseEvent } from "react";
import { cx, Text, Tooltip } from "@/components/common";
import type { SoundboardSound } from "@/discord/types";
import { ClockIcon, LockIcon, PlayIcon, PlusSmallIcon, StarIcon, StarOutlineIcon, WaveformIcon } from "@/icons";
import { t } from "@/i18n";
import { getSoundboardAccess } from "@/stores/actions/guildSoundboard";
import { useAccess } from "@/stores/channelAccess";
import { getGuild } from "@/stores/guild";
import { getPickerSound } from "@/views/audio/soundLibrary";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { SoundDialog } from "@/views/guilds/settings/SoundDialog";
import { canEncodeSound } from "@/views/guilds/settings/soundFile";
import { openModal } from "@/views/menus/shared";
import { toggleFavoriteSound } from "./pickerSettings";
import { getSoundmoji } from "./soundmoji";

export type SoundMode = "chat" | "voice" | "entrance";

export function SoundIcon({ sound, size = 20 }: { sound: SoundboardSound; size?: number }) {
  return sound.emoji_id || sound.emoji_name ? <AccessoryEmoji emoji={{ id: sound.emoji_id ?? null, name: sound.emoji_name ?? null }} size={size} /> : null;
}

export function AddSound({ id, onClose }: { id: string; onClose(): void }) {
  const [encoding, setEncoding] = useState(false);
  const guild = getGuild(id);
  const canUpload = useAccess(() => getSoundboardAccess(id)?.canUpload);
  useEffect(() => {
    if (canUpload) void canEncodeSound().then(setEncoding);
  }, [canUpload]);
  if (!guild) return null;
  const denial = !canUpload ? t("fHo+z1") : !encoding ? "This device can't encode Opus audio for uploads." : undefined;
  function open() {
    const access = getSoundboardAccess(id);
    if (!guild || !access?.canUpload) return;
    onClose();
    openModal((close) => <SoundDialog guild={guild} accountId={access.accountId} close={close} />);
  }
  return <li className="soundTile">
    <Tooltip text={denial} labelChild={false}>
      <button type="button" className="soundUpload" aria-disabled={!!denial} aria-label={t("c1qVYh", { guildName: guild.name })} onClick={denial ? undefined : open}>
        <PlusSmallIcon size="sm" color="currentColor" />
        <Text tag="span" variant="body-xs/semibold" color="none">{t("8Fu/S7")}</Text>
      </button>
    </Tooltip>
  </li>;
}

interface TileProps {
  sound: SoundboardSound;
  mode: SoundMode;
  playing: boolean;
  favorite: boolean;
  lock?: "section" | "always";
  mark?: "favorite" | "frequent" | "none";
  disabled?: boolean;
  fresh?: boolean;
  inspect?(sound: SoundboardSound): void;
  choose(sound: SoundboardSound, keep: boolean): void;
  play(sound: SoundboardSound): void;
  stop(): void;
  onMenu?(event: MouseEvent, sound: SoundboardSound): void;
}

function Mark({ mark }: { mark: "favorite" | "frequent" }) {
  const Icon = mark === "favorite" ? StarIcon : ClockIcon;
  return <Tooltip text={t(mark === "favorite" ? "iJA/TE" : "+cGVV6")}><span className="soundSide soundFavorite"><Icon size="xs" color="currentColor" /></span></Tooltip>;
}

export function SoundTile({ sound, mode, playing, favorite, lock, mark, disabled, fresh, inspect, choose, play, stop, onMenu }: TileProps) {
  const { sound_id: id, guild_id, name } = sound;
  const [side, setSide] = useState(false);
  const Favorite = favorite ? StarIcon : StarOutlineIcon;
  const Insert = lock ? LockIcon : PlayIcon;
  const labels = { emojiName: sound.emoji_name ?? "", soundName: name };
  const current = () => (mode === "chat" ? getSoundmoji(guild_id, id) : getPickerSound(guild_id, id, "preview")) === sound;
  const hover = () => inspect?.(sound);
  const unavailable = sound.available === false;
  const label = t("tuMUJ2", labels);
  const hasEmoji = !!sound.emoji_id || !!sound.emoji_name;
  return <li className="soundTile" data-lock={unavailable ? undefined : lock} data-playing={playing} data-unavailable={unavailable} onMouseEnter={hover} onFocus={hover}
    onContextMenu={onMenu && ((event) => { if (current()) onMenu(event, sound); })}>
    <Tooltip text={unavailable ? t("MDOXJR") : name} delay={unavailable ? undefined : 500} shouldShow={!side} labelChild={false}>
      <button type="button" className={cx("soundInsert", fresh && "isNew")} aria-label={fresh ? `${label}, ${t("y2b7CA")}` : label} aria-disabled={disabled || unavailable}
        onClick={(event) => { if (!disabled && !unavailable && current()) choose(sound, event.shiftKey); }}>
        <span className="soundInfo"><SoundIcon sound={sound} /><Text tag="span" variant="body-xs/medium" color={disabled ? "text-muted" : "none"} className={cx("soundName", hasEmoji && "hasEmoji")}>{name}</Text></span>
        {fresh && <span className="soundSheen" aria-hidden />}
        {!unavailable && <span className="soundOverlay"><Insert size="custom" width={20} height={20} color="currentColor" /></span>}
      </button>
    </Tooltip>
    <span className="soundSides" onMouseEnter={() => setSide(true)} onMouseLeave={() => setSide(false)}>
      <Tooltip text={playing ? t("hHBkuG") : t("/8fYO5", labels)}>
        <button type="button" className="soundSide soundPreview" aria-pressed={playing}
          onClick={() => { if (playing) stop(); else if (current()) play(sound); }}><WaveformIcon size="xs" color="currentColor" /></button>
      </Tooltip>
      {!mark ? <Tooltip text={t(favorite ? "lQLsjc" : "Y5DOs4", labels)}>
        <button type="button" className="soundSide soundFavorite" data-active={favorite} aria-pressed={favorite}
          onClick={() => toggleFavoriteSound(id, current)}><Favorite size="xs" color="currentColor" /></button>
      </Tooltip> : mark !== "none" && <Mark mark={mark} />}
    </span>
  </li>;
}
