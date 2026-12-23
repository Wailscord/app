import { useEffect, type MouseEvent } from "react";
import { ContextMenu, openContextMenu, type MenuEntry } from "@/components/common";
import type { SoundboardSound } from "@/discord/types";
import { menuItems, useContributions } from "@/extensions/registry";
import { DownloadIcon, IdIcon, PencilIcon } from "@/icons";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import { getSoundboardAccess, useGuildSound } from "@/stores/actions/guildSoundboard";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { getGuild } from "@/stores/guild";
import { useSoundboardStore } from "@/stores/soundboard";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { useVoiceStateStore } from "@/stores/voiceState";
import { SoundDialog } from "@/views/guilds/settings/SoundDialog";
import { openAlert } from "@/views/menus/alert";
import { copyText, openModal } from "@/views/menus/shared";
import { settingError } from "@/views/settings/prefs";
import { useCanSendSounds } from "./callSounds";
import { setEntranceSound, useCanSetEntranceSound } from "./entranceSounds.ts";
import { streamConnection, useLiveVoice, type LiveCall } from "./liveVoice";
import { getPickerSound } from "./soundLibrary";

interface SoundMenuProps {
  accountId: string;
  guildId: string;
  id: string;
  edit(): void;
  close(): void;
  picker?: { sound: SoundboardSound; items: MenuEntry[] };
}

export function SoundMenu({ accountId, guildId, id, edit, close, picker }: SoundMenuProps) {
  const current = useGuildSound(guildId, id, accountId);
  const menus = useContributions((s) => s.menus);
  const developer = useUserSetting(isDeveloperMode);
  const sound = picker?.sound ?? current?.sound;
  const items: MenuEntry[] = [];
  if (current?.editable) items.push({ type: "item", id: "edit-soundboard-sound", label: t("ponZcG"), action: edit, icon: PencilIcon });
  if (picker) items.push(...picker.items);
  if (current) items.push({ type: "item", id: "download-soundboard-sound", label: t("/fzLLK"), icon: DownloadIcon, action: () => {
    void DiscordService.saveSound(accountId, guildId, id).catch(() => openAlert({ title: t("mK3tDH"), body: t("jLlfDN") }));
  } });
  if (sound) items.push(...menuItems(menus, "sound", { sound }));
  if (developer) items.push({ type: "item", id: "copy-sound-id", label: t("HJikXp"), icon: IdIcon, action: () => copyText(id) });
  const empty = !sound || !items.length;
  useEffect(() => { if (empty) close(); }, [empty, close]);
  if (empty) return null;
  return <ContextMenu items={items} aria-label={picker ? t("liqwPJ") : sound.name} onClose={close} />;
}

interface CallTarget {
  owner: object;
  call: LiveCall;
  sound: SoundboardSound;
  current(): boolean;
  dismiss(): void;
}

function CallSoundMenu({ owner, call, sound, current, dismiss, close }: CallTarget & { close(): void }) {
  const { guild_id: guildId, sound_id: id } = sound;
  const accountId = getCurrentUserId();
  const target = getChannel(call.channelId)?.guild_id;
  const allowed = useCanSetEntranceSound();
  const send = useCanSendSounds(call);
  useAccess(current);
  useVoiceStateStore(current);
  useSoundboardStore(current);
  useLiveVoice(current);
  const active = send && current();
  useEffect(() => { if (!active) close(); }, [active, close]);
  if (!active || !accountId) return null;
  const items: MenuEntry[] = [];
  if (target && allowed && sound.available !== false) {
    const save = (server: string) => {
      if (!current()) return;
      void setEntranceSound(server, sound, owner).catch((error: unknown) => {
        if (useUserStore.getState().authSession === owner) settingError(error);
      });
    };
    items.push({ type: "item", id: "server-entrance", label: t("p2hUt7"), action: () => save(target) },
      { type: "item", id: "global-entrance", label: t("/yA6Qd"), action: () => save("0") });
  }
  const edit = () => {
    const guild = getGuild(guildId);
    if (!guild || !current() || !getSoundboardAccess(guildId)?.canEdit(sound)) return;
    dismiss();
    openModal((done) => <SoundDialog guild={guild} sound={sound} accountId={accountId} close={done} />);
  };
  return <SoundMenu accountId={accountId} guildId={guildId} id={id} edit={edit} close={close} picker={{ sound, items }} />;
}

export function openSoundMenu(event: MouseEvent, call: LiveCall, sound: SoundboardSound, dismiss: () => void) {
  const owner = useUserStore.getState().authSession;
  const signal = streamConnection(call.channelId)?.signal;
  const target = getChannel(call.channelId)?.guild_id;
  const current = () => useUserStore.getState().authSession === owner && !!signal && !signal.aborted &&
    useLiveVoice.getState().call?.phase === "connected" && getChannel(call.channelId)?.guild_id === target &&
    getLocalVoiceState(target)?.channel_id === call.channelId && getPickerSound(sound.guild_id, sound.sound_id) === sound;
  if (!owner || !current()) return;
  openContextMenu(event, (close) => <CallSoundMenu {...{ owner, call, sound, current, dismiss, close }} />);
}
