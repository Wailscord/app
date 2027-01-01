import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { hasNitroPerk } from "@/discord/nitroPerk";
import type { SoundboardSound } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { DiscordService } from "@/platform/native";
import { orderedFolders } from "@/stores/actions/guildFolderOrder";
import { api } from "@/stores/actions/messages";
import { getChannel, useChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { on } from "@/stores/dispatcher";
import { getUserExperimentBucket, useExperimentStore } from "@/stores/experiments";
import { getGuild, getGuilds, useGuildStore } from "@/stores/guild";
import { can } from "@/stores/permission";
import { canBrowseGuildSounds, getGuildSounds, soundId, useSoundboardStore, watchPickerSounds } from "@/stores/soundboard";
import { getCurrentUser } from "@/stores/user";
import { getGuildFolders, getGuildPositions, useUserSettingsStore } from "@/stores/userSettings";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";

interface Catalog {
  default_sounds: SoundboardSound[];
  premium_sounds: SoundboardSound[];
}

let catalog: Promise<Catalog> | undefined;
let loaded: Catalog | undefined;
const requested = new Map<string, number>();
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => {
  catalog = undefined;
  loaded = undefined;
  requested.clear();
});
on<{ guild_id: string }>(["SOUNDBOARD_SOUNDS", "GUILD_SOUNDBOARD_SOUNDS_UPDATE"], ({ guild_id }) => { requested.delete(guild_id); });

const packNames: Partial<Record<string, MessageKey>> = {
  "1574540482418049106": "ZcGBYv", "1574540482418049107": "ANfV46", "1574540482418049108": "zo9GWH", "1574540482418049109": "hVFFDL",
  "1574540482418049110": "w45wat", "1574540482418049111": "CTvFso", "1574540482418049112": "rbbMa5", "1574540482418049113": "fj9udC",
  "1574540482418049114": "McCIhN", "1574540482418049115": "ZdFqTs", "1574540482439024690": "e26TM3", "1574540482439024691": "08v3re",
};

function builtins(sounds: SoundboardSound[]) {
  const result: SoundboardSound[] = [];
  for (const sound of sounds) {
    const id = soundId(sound.sound_id);
    if (!id) continue;
    const name = packNames[id];
    result.push({ ...sound, name: name ? t(name) : sound.name, sound_id: id, guild_id: "0" });
  }
  return result;
}

export function loadCatalog() {
  if (!catalog) {
    const request: Promise<Catalog> = api<Catalog>("GET", "/soundboard-sounds/catalog").then(({ default_sounds, premium_sounds }) => {
      if (catalog !== request) throw new DOMException("The Discord session changed", "AbortError");
      loaded = { default_sounds: builtins(default_sounds), premium_sounds: builtins(premium_sounds) };
      return loaded;
    });
    catalog = request;
    void request.catch(() => { if (catalog === request) catalog = undefined; });
  }
  return catalog;
}

const noSounds: SoundboardSound[] = [];

export function useNitroSounds(enabled: boolean) {
  const [sounds, setSounds] = useState(() => loaded?.premium_sounds ?? noSounds);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void loadCatalog().then(({ premium_sounds }) => { if (active) setSounds(premium_sounds); }, () => undefined);
    return () => { active = false; };
  }, [enabled]);
  return enabled ? sounds : noSounds;
}

export function getDefaultSound(id: string) {
  return loaded?.default_sounds.find((sound) => sound.sound_id === id);
}

export function canUseSoundsEverywhere() {
  return hasNitroPerk(getCurrentUser(), 4);
}

export function externalSounds(channelId: string, preview = false) {
  const channel = getChannel(channelId);
  return !!channel && (preview || canUseSoundsEverywhere()) && (!channel.guild_id || can(Permissions.USE_EXTERNAL_SOUNDS, channel));
}

export interface SoundGroup {
  id: string;
  title: string;
  sounds: SoundboardSound[];
}

const empty: string[] = [];
const noGroups: SoundGroup[] = [];
const deadline = 10_000;
const nitroPlacement = murmurhash3("2026-11-nitro-default-sounds");

function nitroSoundsEnabled() {
  const bucket = getUserExperimentBucket(nitroPlacement);
  return bucket >= 1 && bucket <= 3;
}

export function getPickerSound(source: string, id: string, mode: "select" | "saved" | "preview" = "select") {
  if (source !== "0") return canBrowseGuildSounds(source) ? getGuildSounds(source)?.find((s) => s.sound_id === id) : undefined;
  return getDefaultSound(id) ?? ((mode === "saved" || nitroSoundsEnabled()) && (mode === "preview" || canUseSoundsEverywhere())
    ? loaded?.premium_sounds.find((s) => s.sound_id === id) : undefined);
}

function requestGroups(ids: string[]) {
  const owner = useSoundboardStore.getState().sounds;
  const now = Date.now();
  const missing = ids.filter((id) => !getGuildSounds(id) && canBrowseGuildSounds(id) && (requested.get(id) ?? 0) <= now);
  if (!missing.length) return;
  for (const id of missing) requested.set(id, now + deadline);
  return DiscordService.gatewaySend(31, { guild_ids: missing }).catch((error: unknown) => {
    if (owner !== useSoundboardStore.getState().sounds) return;
    for (const id of missing) if (requested.get(id) === now + deadline) requested.delete(id);
    throw error;
  });
}

export async function loadPickerSound(source: string, id: string, signal: AbortSignal) {
  const started = Date.now();
  if (source === "0") await loadCatalog();
  else if (!getGuildSounds(source)) {
    const owner = useSoundboardStore.getState().sounds;
    await new Promise<void>((resolve) => {
      const finish = () => {
        off();
        clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        resolve();
      };
      const timer = setTimeout(finish, deadline);
      const off = useSoundboardStore.subscribe((s) => {
        if (s.sounds !== owner || s.sounds.has(source)) finish();
      });
      signal.addEventListener("abort", finish, { once: true });
      void requestGroups([source])?.catch(finish);
    });
  }
  if (!signal.aborted && Date.now() - started < deadline) return getPickerSound(source, id, "saved");
}

function useLibrary(ids: string[], enabled: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [sounds, setSounds] = useState<Catalog | undefined>(() => loaded);
  const [failed, setFailed] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const owner = useSoundboardStore((s) => enabled ? s.sounds : undefined);
  const pending = useSoundboardStore(() => ids.some((id) => !getGuildSounds(id)));
  useEffect(() => {
    if (!owner) return;
    const release = watchPickerSounds(ids);
    let active = true;
    setFailed(false);
    setTimedOut(false);
    const current = () => active && owner === useSoundboardStore.getState().sounds;
    const fail = () => { if (current()) setFailed(true); };
    queueMicrotask(() => {
      if (!current()) return;
      void loadCatalog().then((result) => { if (current()) setSounds(result); }, fail);
      void requestGroups(ids)?.catch(fail);
    });
    return () => { active = false; queueMicrotask(release); };
  }, [ids, owner, attempt]);
  const ready = sounds === loaded ? sounds : undefined;
  const waiting = enabled && (pending || !ready);
  useEffect(() => {
    if (!waiting || failed) return;
    const timer = setTimeout(() => setTimedOut(true), deadline);
    return () => clearTimeout(timer);
  }, [waiting, failed, ids, attempt, owner]);
  const error = waiting && (failed || timedOut) ? t("O1iRT8") : "";
  return { sounds: ready, error, loading: !error && waiting, retry: () => setAttempt((n) => n + 1) };
}

export function useSoundLibrary(channelId: string | undefined, mode: "call" | "wheel" | "picker" | "draft" | "entrance") {
  const enabled = !!channelId || mode === "entrance";
  const guilds = useGuildStore(() => enabled ? getGuilds() : undefined);
  const home = useChannel(channelId)?.guild_id;
  const external = useAccess(() => mode === "entrance" || !!channelId && externalSounds(channelId, mode === "picker" || mode === "call"));
  const placement = useExperimentStore(nitroSoundsEnabled);
  const premium = useAccess(() => placement && (mode === "call" || mode === "entrance" && canUseSoundsEverywhere()));
  const order = useUserSettingsStore((s) => external ? s.settings.guildFolders : undefined);
  const candidates = useMemo(() => {
    if (!guilds) return empty;
    const ids = home ? [home] : [];
    if (!external) return ids;
    for (const folder of orderedFolders(guilds.map((g) => g.id), getGuildFolders(), getGuildPositions())) {
      for (const id of folder.guildIds) if (id !== home) ids.push(id);
    }
    return ids;
  }, [home, guilds, order, external]);
  const visible = useShallow((ids: string[]) => ids.length ? ids.filter(canBrowseGuildSounds) : empty);
  const ids = useAccess(() => visible(candidates));
  const { sounds, ...status } = useLibrary(ids, enabled);
  const version = useSoundboardStore((s) => enabled ? s.v : 0);
  const groups = useMemo(() => {
    if (!enabled) return noGroups;
    const result: SoundGroup[] = [];
    for (const id of ids) {
      const guild = getGuild(id);
      const list = getGuildSounds(id);
      if (guild && list?.length) result.push({ id, title: guild.name, sounds: list });
    }
    if (sounds) {
      result.push({ id: "0", title: t("Rtvk9X"), sounds: sounds.default_sounds });
      if (premium && sounds.premium_sounds.length) result.push({ id: "premium", title: t("zzXrvT"), sounds: sounds.premium_sounds });
    }
    return result;
  }, [enabled, ids, version, guilds, sounds, premium]);
  return { ...status, groups, sounds };
}
