import { DiscordService } from "@/platform/native";
import { ChannelType } from "@/discord/types";
import { t } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import { channelPath, navigateToGuild, navigate, getPath, getRoute } from "@/router";
import { getChannel } from "../channel";
import { canReadHistory, canViewGuildContent } from "../channelAccess";
import { getSelectedChannelId } from "../selected";
import { getGuild, isJoinedGuild, isLurkingGuild, useGuildStore } from "../guild";
import { getCurrentUser, getCurrentUserId } from "../user";
import { emit } from "../dispatcher";
import { touch } from "../core";
import { useLurkingStore } from "../lurking";
import { setGameCommunityPendingReturn, useGameCommunityStore } from "../gameCommunities";
import { loadApplicationGuilds, recordDiscoveryRequest, useScreeningStore, type JoinRequest } from "./memberScreening";
import { api, sendInSession, sendRequest } from "./messages";
import type { GameRecord } from "@/discord/games";

interface GuildJoinResponse { id: string; join_request?: JoinRequest; show_verification_form?: boolean }
type GuildJoinOptions =
  | { lurker: true; location?: string; loadId?: string; source?: string; current?: () => boolean }
  | { lurker: false; source: string; fromDirectory?: boolean; direct?: boolean };
const requests = new Map<string, { generation: number; promise: Promise<void> }>();

function assertSession(generation: number) {
  const state = useLurkingStore.getState();
  if (state.generation !== generation || !state.connected || !getCurrentUserId()) throw new DOMException("The Discord session changed", "AbortError");
}
function waitForGuild(guildId: string, generation: number, joined: boolean): Promise<void> {
  assertSession(generation);
  if (joined ? isJoinedGuild(guildId) : getGuild(guildId)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const check = () => {
      try {
        assertSession(generation);
        if (!(joined ? isJoinedGuild(guildId) : getGuild(guildId))) return;
        cleanup();
        resolve();
      } catch (error) { cleanup(); reject(error); }
    };
    const offGuild = useGuildStore.subscribe(check);
    const offSession = useLurkingStore.subscribe(check);
    function cleanup() { offGuild(); offSession(); }
    check();
  });
}
export function openDiscoveryScreening(guildId: string, inviteCode?: string) {
  if (!isJoinedGuild(guildId) && !useScreeningStore.getState().requests.has(guildId)) {
    useScreeningStore.setState({ prompt: { guildId, returnTo: getPath(), inviteCode } });
  }
  navigate(`/member-verification/${guildId}`);
}

async function joinGuild(guildId: string, options: GuildJoinOptions): Promise<"ready" | "screening"> {
  const { lurker, source } = options;
  const state = useLurkingStore.getState();
  const generation = state.generation;
  assertSession(generation);
  if ((BigInt(getCurrentUser()?.flags ?? 0) & 0x100000000000n) !== 0n) throw new Error(t("RW4lJz"));
  const sessionId = lurker ? state.sessionId || await DiscordService.sessionId() : "";
  assertSession(generation);
  if (lurker && getGuild(guildId)) return "ready";
  if (lurker && !sessionId) throw new Error(t("RW4lJz"));
  const query: Record<string, string[]> = { lurker: [String(lurker)] };
  if (lurker) {
    query.session_id = [sessionId];
    if (options.location) query.location = [options.location];
    if (options.loadId) query.recommendation_load_id = [options.loadId];
  }
  if (!lurker && options.fromDirectory) query.from_directory = ["true"];
  const context = source === undefined ? {} : { source };
  const { body: response } = await sendInSession((proof) => {
    if (lurker && options.current && !options.current()) throw new DOMException("The forward is no longer visible", "AbortError");
    if (proof.captcha && (lurker ? getGuild(guildId) : options.direct ? isJoinedGuild(guildId) : !isLurkingGuild(guildId))) throw new DOMException("Guild membership changed", "AbortError");
    return sendRequest<GuildJoinResponse>("PUT", `/guilds/${guildId}/members/@me`, query, {}, { context, ...proof });
  }, () => assertSession(generation));
  assertSession(generation);
  if (response?.id !== guildId) throw new Error(t("4sILBU"));
  const guild = getGuild(guildId);
  if (response.join_request) {
    const applicationGuild = guild ?? (source ? useGameCommunityStore.getState().guilds.get(guildId)?.guild : undefined);
    if (applicationGuild) recordDiscoveryRequest(applicationGuild, response.join_request);
    else {
      emit("GUILD_JOIN_REQUEST_UPDATE", { guild_id: guildId, request: response.join_request });
      await loadApplicationGuilds();
      assertSession(generation);
    }
  }
  if (response.show_verification_form === true || (response.join_request && !isJoinedGuild(guildId) && useScreeningStore.getState().requests.has(guildId))) {
    if (!lurker || !options.current || options.current()) openDiscoveryScreening(guildId);
    return "screening";
  }
  await waitForGuild(guildId, generation, !lurker);
  if (!lurker) emit("GUILD_ONBOARDING_START", { guildId });
  return "ready";
}

export async function previewDiscoveredGuild(guildId: string, loadId?: string): Promise<void> {
  return previewGuild(guildId, { loadId });
}

export async function previewGameCommunity(guildId: string, game: GameRecord, loadId: string): Promise<void> {
  return previewGuild(guildId, { loadId, game });
}

interface ForwardTarget { channelId: string; messageId?: string; current: () => boolean }
interface PreviewOptions { loadId?: string; game?: GameRecord; forward?: ForwardTarget }

export async function previewForwardedMessage(guildId: string, channelId: string, messageId: string, current: () => boolean) {
  if (!snowflake(channelId) || !snowflake(messageId) || !current()) return;
  return previewGuild(guildId, { forward: { channelId, messageId, current } });
}

export async function previewMediaChannel(guildId: string, channelId: string, current: () => boolean) {
  if (!snowflake(channelId) || !current()) return;
  return previewGuild(guildId, { forward: { channelId, current } });
}

async function previewGuild(guildId: string, { loadId, game, forward }: PreviewOptions): Promise<void> {
  if (!snowflake(guildId)) throw new Error(t("4sILBU"));
  const state = useLurkingStore.getState();
  const generation = state.generation;
  assertSession(generation);
  const old = requests.get(guildId);
  if (old?.generation === generation) return old.promise;
  const communityGeneration = game && useGameCommunityStore.getState().generation;
  function openGuild() {
    if (forward) {
      if (!forward.current() || !canViewGuildContent(guildId)) return;
      const target = getChannel(forward.channelId);
      if (!forward.messageId) {
        if (target?.guild_id === guildId && target.type === ChannelType.GUILD_MEDIA && canReadHistory(target)) navigate(channelPath(guildId, target.id));
        else navigateToGuild(guildId);
        return;
      }
      if (target && (target.guild_id !== guildId || !canReadHistory(target))) return;
      navigate(channelPath(guildId, forward.channelId, forward.messageId));
      return;
    }
    navigateToGuild(guildId);
    if (!game || communityGeneration === undefined) return;
    const channelId = getSelectedChannelId();
    if (channelId) setGameCommunityPendingReturn(game, channelId, communityGeneration);
  }
  if (getGuild(guildId)) return openGuild();
  const promise = (async () => {
    state.pending.add(guildId);
    state.opened.add(guildId);
    touch(useLurkingStore);
    try {
      const location = game ? "Game Profile Communities" : loadId ? "Guild Discovery" : undefined;
      const result = await joinGuild(guildId, { lurker: true, location, loadId, source: game ? location : undefined, current: forward?.current });
      assertSession(generation);
      if (result === "ready" && getGuild(guildId)) openGuild();
    } finally {
      if (generation === useLurkingStore.getState().generation) {
        state.pending.delete(guildId);
        touch(useLurkingStore);
      }
      if (requests.get(guildId)?.generation === generation) requests.delete(guildId);
      if (forward && generation === useLurkingStore.getState().generation && isLurkingGuild(guildId)) {
        const route = getRoute();
        if (!("guildId" in route) || route.guildId !== guildId) await stopLurkingGuild(guildId);
      }
    }
  })();
  requests.set(guildId, { generation, promise });
  return promise;
}

export async function joinDirectoryGuild(guildId: string): Promise<boolean> {
  return await joinGuild(guildId, { lurker: false, source: "Directory Channel Entry", fromDirectory: true }) === "ready";
}

export async function joinPreviewedGuild(guildId: string): Promise<void> {
  if (!isLurkingGuild(guildId)) return;
  const state = useLurkingStore.getState();
  if (state.pending.has(guildId) || state.leaving.has(guildId)) return;
  const generation = state.generation;
  state.pending.add(guildId);
  touch(useLurkingStore);
  try { await joinGuild(guildId, { lurker: false, source: "Chat Input Blocker - Lurker Mode" }); }
  finally {
    if (generation === useLurkingStore.getState().generation) { state.pending.delete(guildId); touch(useLurkingStore); }
  }
}

export async function joinEventGuild(guildId: string): Promise<void> {
  const state = useLurkingStore.getState();
  if (!snowflake(guildId) || state.pending.has(guildId)) return;
  const generation = state.generation;
  state.pending.add(guildId);
  touch(useLurkingStore);
  try { await joinGuild(guildId, { lurker: false, direct: true, source: "Guild Event Embed" }); }
  finally {
    if (generation === useLurkingStore.getState().generation) { state.pending.delete(guildId); touch(useLurkingStore); }
  }
}

export async function stopLurkingGuild(guildId: string): Promise<void> {
  const state = useLurkingStore.getState();
  if (!isLurkingGuild(guildId) || state.leaving.has(guildId) || state.pending.has(guildId)) return;
  const generation = state.generation;
  assertSession(generation);
  state.leaving.add(guildId);
  touch(useLurkingStore);
  try {
    await api("DELETE", `/users/@me/guilds/${guildId}`, { lurking: true });
    assertSession(generation);
    if (isLurkingGuild(guildId)) emit("GUILD_DELETE", { id: guildId, lurking: true });
  } finally {
    if (generation === useLurkingStore.getState().generation) { state.leaving.delete(guildId); touch(useLurkingStore); }
  }
}

export async function stopLeftPreviews(): Promise<void> {
  const route = getRoute();
  const current = "guildId" in route ? route.guildId : null;
  const { opened, pending } = useLurkingStore.getState();
  if (current && isLurkingGuild(current)) opened.add(current);
  await Promise.all([...opened].filter((id) => id !== current).map(async (id) => {
    await stopLurkingGuild(id);
    if (!isLurkingGuild(id) && !pending.has(id)) opened.delete(id);
  }));
}
