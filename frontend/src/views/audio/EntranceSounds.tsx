import { useEffect, useMemo, useRef, useState, type ComponentPropsWithRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { Button, Popout, Text, Tooltip, type SelectOption } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import type { Guild, SoundboardSound } from "@/discord/types";
import { NitroWheelIcon, PencilIcon, StopIcon, TrashIcon, VoiceNormalIcon, WarningIcon, WaveformIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { orderedFolders } from "@/stores/actions/guildFolderOrder";
import { useAccess } from "@/stores/channelAccess";
import { getGuild, getGuilds, isJoinedGuild, useGuildStore } from "@/stores/guild";
import { canBrowseGuildSounds } from "@/stores/soundboard";
import { useUserStore } from "@/stores/user";
import { getGuildFolders, getGuildPositions, useUserSetting, useUserSettingsStore } from "@/stores/userSettings";
import { guildIconURL } from "@/utils/cdn";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { guildAcronym } from "@/views/guilds/ordering";
import { settingError } from "@/views/settings/prefs";
import { FieldSet } from "@/views/settings/ui";
import { setEntranceSound, useCanSetEntranceSound, useEntranceSound } from "./entranceSounds.ts";
import { useSoundLibrary, type SoundGroup } from "./soundLibrary";
import { soundboardVolume, useSoundPreview } from "./soundPreview";
import { EntrancePicker } from "./VoiceSoundboard";
import "./entranceSounds.css";

const help = "https://support.discord.com/hc/articles/12612888127767";
const globalTarget = "0";

function canTarget(id: string) {
  return isJoinedGuild(id) && canBrowseGuildSounds(id);
}

function useTargets() {
  const guilds = useGuildStore(() => getGuilds());
  const order = useUserSettingsStore((s) => s.settings.guildFolders);
  const ids = useMemo(() => orderedFolders(guilds.map((guild) => guild.id), getGuildFolders(), getGuildPositions())
    .flatMap((folder) => folder.guildIds), [guilds, order]);
  const visible = useShallow((candidates: string[]) => candidates.filter(canTarget));
  return useAccess(() => visible(ids));
}

function resolveSound(groups: SoundGroup[], choice?: { guildId: string; soundId: string }) {
  if (!choice) return;
  for (const group of groups) {
    if (group.id !== choice.guildId && !(choice.guildId === "0" && group.id === "premium")) continue;
    const sound = group.sounds.find((item) => item.sound_id === choice.soundId);
    if (sound) return sound;
  }
}

function SoundPill({ target, groups }: { target: string; groups: SoundGroup[] }) {
  const choice = useEntranceSound(target);
  const sound = !choice?.inherited && resolveSound(groups, choice);
  if (!sound) return null;
  return <span className="entrancePill">
    {sound.emoji_id || sound.emoji_name ? <AccessoryEmoji emoji={{ id: sound.emoji_id ?? null, name: sound.emoji_name ?? null }} size={16} />
      : <VoiceNormalIcon size="xs" />}
    <Text tag="span" variant="body-xs/medium">{sound.name}</Text>
  </span>;
}

function GuildBadge({ guild }: { guild: Guild }) {
  const src = guildIconURL(guild, 64);
  return src ? <img className="entranceGuildIcon" src={src} alt="" />
    : <span aria-hidden className="entranceGuildIcon">{guildAcronym(guild.name).slice(0, 3)}</span>;
}

function EntranceButton({ label, ...props }: ComponentPropsWithRef<"button"> & { label: string }) {
  return <Tooltip text={label} shouldShow={!props["aria-expanded"]}>
    <button type="button" className="entranceAction wc-focus-ring" aria-label={label} {...props} />
  </Tooltip>;
}

function SoundControl({ target, library, saving, save }: {
  target: string; library: ComponentPropsWithRef<typeof EntrancePicker>["library"]; saving: boolean; save(sound: SoundboardSound | null): void;
}) {
  const allowed = useCanSetEntranceSound();
  const choice = useEntranceSound(target);
  const sound = resolveSound(library.groups, choice);
  const missing = choice && !sound && !library.loading && !library.error;
  const volume = useUserSetting(soundboardVolume);
  const preview = useSoundPreview();
  const edit = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const playing = sound && preview.playing === sound.sound_id;
  const previewLabel = playing ? t("hHBkuG") : !volume ? t("OASXjt") : sound?.available === false ? t("/a5qY0")
    : t("/8fYO5", { emojiName: sound?.emoji_name ?? "", soundName: sound?.name ?? "" });
  useEffect(() => preview.stop, [preview.stop, sound?.sound_id]);
  return <div className="entranceControl">
    <Text variant="body-sm/medium" color="text-strong">{tx("I2TsYN", {
      nitroWheelHook: (_, key) => <NitroWheelIcon key={key} size="xs" className="entranceNitro" />,
    })}</Text>
    <div className="entranceSound" aria-busy={saving || (!!choice && library.loading && !sound)}>
      {(sound?.emoji_id || sound?.emoji_name) && <AccessoryEmoji emoji={{ id: sound.emoji_id ?? null, name: sound.emoji_name ?? null }} />}
      <Text variant="body-md/normal" color="text-strong" className="entranceName" aria-live="polite" title={sound?.name}>
        {!sound ? t(choice && library.loading ? "pfChQr" : "PoWNfe") : choice?.inherited ? tx("B6HU6O", { soundName: sound.name,
          subtextHook: (text, key) => <Text key={key} tag="span" variant="body-xs/medium" color="text-default">{text}</Text>,
        }) : sound.name}
      </Text>
      {sound ? <EntranceButton label={previewLabel} aria-pressed={!!playing} aria-disabled={!volume || sound.available === false}
        onClick={() => { if (volume && sound.available !== false) preview.toggle({ id: sound.sound_id, volume: sound.volume }); }}>
        {playing ? <StopIcon size="sm" /> : <WaveformIcon size="sm" />}
      </EntranceButton> : <WaveformIcon size="sm" className="entranceNoPreview" />}
      <div className="entranceActions">
        <Popout position="left" shouldShow={open} onRequestClose={() => setOpen(false)} onRequestOpen={() => {
          if (saving) return;
          preview.stop();
          setOpen(true);
        }} renderPopout={({ closePopout }) =>
          <EntrancePicker library={library} allowed={allowed} close={closePopout} onSelect={(next) => {
            if (!allowed || saving) return;
            closePopout();
            save(next);
          }} />}>
          <EntranceButton ref={edit} label={t("uOe0Az")} aria-disabled={saving} aria-haspopup="dialog"><PencilIcon size="sm" /></EntranceButton>
        </Popout>
        {choice && !choice.inherited && <EntranceButton label={t("jmtcGA")} disabled={saving} onClick={() => {
          preview.stop();
          edit.current?.focus();
          save(null);
        }}><TrashIcon size="sm" color="var(--icon-feedback-critical)" /></EntranceButton>}
      </div>
    </div>
    {missing && <div role="status" className="entranceNotice"><WarningIcon size="sm" color="var(--icon-feedback-warning)" />
      <Text variant="body-sm/normal">{t("WkPsFR")}</Text></div>}
    {sound && preview.error && <Text variant="body-sm/medium" role="alert" color="text-feedback-critical">{preview.error}</Text>}
    {library.error && <div className="entranceRetry">
      <Text variant="body-sm/medium" role="alert" color="text-feedback-critical">{library.error}</Text>
      <Button size="small" variant="secondary" onClick={library.retry}>{t("w3ND8L")}</Button>
    </div>}
  </div>;
}

function Settings({ owner }: { owner: object }) {
  const library = useSoundLibrary(undefined, "entrance");
  const ids = useTargets();
  const [target, setTarget] = useState(globalTarget);
  const [saving, setSaving] = useState(false);
  if (target !== globalTarget && !ids.includes(target)) setTarget(globalTarget);
  const current = getGuild(target);
  const options = (query: string) => {
    const term = query.trim().toLocaleLowerCase();
    const items: SelectOption<string>[] = [];
    function add(value: string, label: string, guild?: Guild) {
      if (term && !label.toLocaleLowerCase().includes(term)) return;
      items.push({ value, label: <span className="entranceOption">
        {guild && <GuildBadge guild={guild} />}<span>{label}</span><SoundPill target={value} groups={library.groups} />
      </span> });
    }
    add(globalTarget, t("CpEUP/"));
    for (const id of ids) {
      const guild = getGuild(id);
      if (guild) add(id, guild.name, guild);
    }
    return items;
  };
  const save = async (sound: SoundboardSound | null) => {
    const valid = () => owner === useUserStore.getState().authSession && (target === globalTarget || canTarget(target));
    if (saving || !valid()) return;
    setSaving(true);
    try {
      await setEntranceSound(target, sound, owner);
    } catch (error) {
      if (valid()) settingError(error);
    } finally {
      setSaving(false);
    }
  };
  return <FieldSet title={t("nzUc3B")} subtitle={tx("u9RWmv", {
    helpdeskArticle: help, $link: (children, key) => <a key={key} {...contentLink(help)}>{children}</a>,
  })}>
    <div className="entranceControl">
      <Text variant="body-sm/medium" color="text-strong">{t("ref7Ki")}</Text>
      <div className="entranceTarget">
        {current && <GuildBadge guild={current} />}
        <SearchableSelect label={t("ref7Ki")} value={target} text={current?.name ?? t("CpEUP/")} disabled={saving}
          placeholder={t("kMgj+e")} options={options} onChange={setTarget} />
      </div>
    </div>
    <SoundControl key={target} target={target} library={library} saving={saving} save={save} />
  </FieldSet>;
}

export function EntranceSounds() {
  const owner = useUserStore((s) => s.authSession);
  const [session, setSession] = useState({ owner, key: 0 });
  if (owner !== session.owner) setSession({ owner, key: session.key + 1 });
  return owner && <Settings key={session.key} owner={owner} />;
}
