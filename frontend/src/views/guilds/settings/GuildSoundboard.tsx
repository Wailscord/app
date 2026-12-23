import { useEffect, useState, type MouseEvent } from "react";
import { Avatar, Button, ConfirmModal, Heading, openContextMenu, Spinner, Text, Tooltip } from "@/components/common";
import type { Guild, SoundboardSound } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { BoostGemIcon, ImageIcon, PencilIcon, PlayIcon, SoundboardIcon, StopIcon, TrashIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { useUser } from "@/stores/user";
import { deleteGuildSound, getSoundboardAccess, requestGuildSounds } from "@/stores/actions/guildSoundboard";
import { requestMembers } from "@/stores/actions/members";
import { useSoundboardStore } from "@/stores/soundboard";
import { displayName, userAvatarURL } from "@/utils";
import { useSoundPreview } from "@/views/audio/soundPreview";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { SoundMenu } from "@/views/audio/SoundMenu";
import { openUserProfileModal } from "@/views/profile";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { BoostBanner } from "./BoostUpsell";
import { SoundDialog } from "./SoundDialog";
import { canEncodeSound } from "./soundFile";
import "./guildSoundboard.css";

type Access = NonNullable<ReturnType<typeof getSoundboardAccess>>;
type Action = { type: "edit" | "delete"; id: string } | { type: "upload" };

function Uploader({ sound }: { sound: SoundboardSound }) {
  const id = sound.user_id ?? sound.user?.id;
  const user = useUser(id) ?? sound.user;
  useEffect(() => {
    if (!user && id) requestMembers(sound.guild_id, [id]);
  }, [sound.guild_id, id, user]);
  if (!id) return null;
  return <button className="guildSoundUploader" onClick={() => openUserProfileModal(id, sound.guild_id)}>
    {user && <Avatar size={24} aria-hidden src={userAvatarURL(user, false, 32)} />}
    <Text tag="span" variant="body-sm/normal" lineClamp={1}>{user ? displayName(user) : id}</Text>
  </button>;
}

interface RowProps {
  guild: Guild;
  sound: SoundboardSound;
  access: Access;
  preview: ReturnType<typeof useSoundPreview>;
  open(action: Action): void;
}

function SoundRow({ guild, sound, access, preview, open }: RowProps) {
  const { sound_id: id, name, emoji_id, emoji_name } = sound;
  const editable = access.canEdit(sound);
  const playing = preview.playing === id;
  const emoji = emoji_id ? guild.emojis.find((e) => e.id === emoji_id) ?? { id: emoji_id, name: null }
    : emoji_name && { id: null, name: emoji_name };
  const edit = () => open({ type: "edit", id });
  const menu = (event: MouseEvent) => openContextMenu(event, (close) =>
    <SoundMenu accountId={access.accountId} guildId={guild.id} id={id} edit={edit} close={close} />);
  return <div className="guildSoundRow" onContextMenu={menu} data-active={playing || undefined}>
    <div className="guildSoundEmoji">{emoji ? <AccessoryEmoji emoji={emoji} /> : <ImageIcon size="md" />}</div>
    <button className="guildSoundName" aria-label={`${t(playing ? "hHBkuG" : "Kd4uxG")} ${name}`} aria-pressed={playing}
      onClick={() => preview.toggle({ id, volume: sound.volume })}>
      <Text tag="span" variant="body-sm/normal" lineClamp={1}>{name}</Text>
      {playing ? <StopIcon size="xs" /> : <PlayIcon size="xs" />}
    </button>
    <Uploader sound={sound} />
    {editable && <div className="guildSoundActions">
      <Tooltip text={t("ponZcG")} labelChild={false}><Button variant="secondary" size="small" icon={PencilIcon}
        onClick={edit} aria-label={`${t("ponZcG")} ${name}`} /></Tooltip>
      <Tooltip text={t("oyYWHE")} labelChild={false}><Button variant="critical-secondary" size="small" icon={TrashIcon}
        onClick={() => open({ type: "delete", id })} aria-label={t("PR/VbI", { soundName: name })} /></Tooltip>
    </div>}
  </div>;
}

function SoundModal({ action, access, guild, close }: { action: Action; access: Access; guild: Guild; close(): void }) {
  if (action.type === "upload") return access.canUpload && <SoundDialog guild={guild} accountId={access.accountId} close={close} />;
  const sound = access.sounds?.find((s) => s.sound_id === action.id);
  if (!sound || !access.canEdit(sound)) return null;
  if (action.type === "edit") return <SoundDialog guild={guild} accountId={access.accountId} sound={sound} close={close} />;
  const remove = async () => {
    try {
      await deleteGuildSound(guild.id, sound.sound_id);
    } catch (e) {
      showToast(e instanceof Error ? e.message : t("4sILBU"), { kind: "error" });
    }
  };
  const soundName = sound.name;
  return <ConfirmModal title={t("PR/VbI", { soundName })} variant="danger" confirmText={t("oyYWHE")} onClose={close} onConfirm={remove}>
    {tx("u6+CmN", { soundName, $b: (children, key) => <strong key={key}>{children}</strong> })}
  </ConfirmModal>;
}

function useSounds(guildId: string) {
  const sounds = useSoundboardStore((s) => s.sounds.get(guildId));
  const [revision, retry] = useState(0);
  const [error, setError] = useState("");
  const [supported, setSupported] = useState<boolean>();
  useEffect(() => { void canEncodeSound().then(setSupported); }, []);
  useEffect(() => {
    if (sounds) return;
    let live = true;
    setError("");
    const timeout = setTimeout(() => setError(t("jc3TMB")), 10_000);
    void requestGuildSounds(guildId).catch((e: unknown) => {
      clearTimeout(timeout);
      if (live) setError(e instanceof Error ? e.message : t("O1iRT8"));
    });
    return () => { live = false; clearTimeout(timeout); };
  }, [sounds, guildId, revision]);
  return { sounds, error, supported, retry: () => retry((n) => n + 1) };
}

const tierSounds = [8, 24, 36, 48];

function MoreSlots({ guild, count, full }: { guild: Guild; count: number; full: boolean }) {
  const tier = guild.features.includes("MORE_SOUNDBOARD") ? 3 : guild.premium_tier ?? 0;
  const level = tier + 1;
  if (level > 3 || count < tierSounds[tier] - 2) return null;
  return <BoostBanner plain guild={guild} tier={level} title={t("zT9SxY")} button={full ? t("cYzxGn") : undefined}
    text={t("OKqEAU", { level, numAdditional: tierSounds[level] - tierSounds[tier] })} />;
}

export function GuildSoundboard({ guild }: { guild: Guild }) {
  const { sounds, error, supported, retry } = useSounds(guild.id);
  const [action, setAction] = useState<Action>();
  const preview = useSoundPreview();
  const { playing, stop } = preview;
  useEffect(() => {
    if (playing && !sounds?.some((s) => s.sound_id === playing)) stop();
  }, [playing, sounds, stop]);
  const access = getSoundboardAccess(guild.id);
  if (!access) return <Text role="alert">{t("RW4lJz")}</Text>;
  if (!sounds) return error ? <div className="guildSoundRetry">
    <Text role="alert" color="text-feedback-critical">{error}</Text>
    <Button variant="secondary" size="small" onClick={retry}>{t("w3ND8L")}</Button>
  </div> : <Spinner />;
  const open = (next: Action) => { stop(); setAction(next); };
  const slots = Math.max(0, access.capacity - sounds.length);
  const boostLevel = guild.premium_tier ?? 0;
  const upload = <Button disabled={!supported || !access.canUpload} onClick={() => open({ type: "upload" })}>{t("/uNYPJ")}</Button>;
  return <div className="guildSoundboard">
    <Heading variant="heading-lg/semibold">{t("OWQNYr")}</Heading>
    <Text className="guildSoundHelp" variant="body-sm/normal">{t("BohnsE")}</Text>
    {supported === false && <Text variant="body-sm/normal" color="text-feedback-warning" role="alert">This device can't encode Opus audio for uploads.</Text>}
    {preview.error && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{preview.error}</Text>}
    {sounds.length === 0 ? <div className="guildSoundEmpty">
      <SoundboardIcon width={56} height={56} />
      <Heading variant="heading-lg/semibold">{t("I6P1p7")}</Heading>
      <Text variant="body-sm/normal" color="text-subtle">{t("ZhoSBI")}</Text>
      {upload}
    </div> : <>
      {upload}
      <Heading className="guildSoundSlots" variant="heading-sm/semibold">
        {boostLevel > 0 && <Tooltip text={t("tuuJJT", { currentBoostLevel: boostLevel })}>
          <button type="button" className="guildSoundLevel wc-focus-ring" onClick={() => openBoostPerks(guild.id)}><BoostGemIcon size="md" /></button>
        </Tooltip>}
        {t(boostLevel > 0 ? "HHCdvU" : "7E9Hdz", { slots, totalSlots: access.capacity, boostLevel })}
      </Heading>
      <MoreSlots guild={guild} count={sounds.length} full={slots === 0} />
      <div className="guildSoundTable">
        {(["sMOuuS", "lLFvlT", "85qMS/"] as const).map((label) => <Heading key={label} variant="heading-xs/semibold">{t(label)}</Heading>)}
        {sounds.map((sound) => <SoundRow key={sound.sound_id} guild={guild} sound={sound} access={access} preview={preview} open={open} />)}
      </div>
    </>}
    {action && <SoundModal action={action} access={access} guild={guild} close={() => setAction(undefined)} />}
  </div>;
}
