import type { VoiceState } from "@/discord/types";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";

export interface StageInstance {
  id: string;
  guild_id: string;
  channel_id: string;
  topic: string;
  privacy_level: number;
  guild_scheduled_event_id?: string | null;
  invite_code?: string | null;
}

export function stageRole(state: VoiceState) {
  if (state.suppress) return state.request_to_speak_timestamp == null ? "audience" : "requested";
  return state.request_to_speak_timestamp == null ? "speaker" : "invited";
}

export const useStageStore = defineStore(() => ({ v: 0, byChannel: new Map<string, StageInstance>() }));
const stages = () => useStageStore.getState().byChannel;
export const getStage = (channelId: string) => stages().get(channelId);
export const useStage = (channelId: string) => useStageStore(() => getStage(channelId));

export const stageSession = (channelId: string) => getStage(channelId)?.id ?? channelId;

export function idleStage(channel: { id: string; guild_id?: string | null }): StageInstance | undefined {
  if (channel.guild_id) return { id: channel.id, guild_id: channel.guild_id, channel_id: channel.id, topic: "", privacy_level: 2 };
}

type StageGuild = { id: string; stage_instances?: StageInstance[] };
function hydrate(guild: StageGuild) {
  for (const stage of guild.stage_instances ?? []) {
    if (stage.guild_id === guild.id) stages().set(stage.channel_id, stage);
  }
}

function clearGuild({ id }: { id: string }) {
  for (const [channelId, stage] of stages()) {
    if (stage.guild_id === id) stages().delete(channelId);
  }
  touch(useStageStore);
}

on<{ guilds: StageGuild[] }>("READY", ({ guilds }) => {
  stages().clear();
  for (const guild of guilds) hydrate(guild);
  touch(useStageStore);
});
on<StageGuild>("GUILD_CREATE", (guild) => {
  clearGuild(guild);
  hydrate(guild);
});
on("GUILD_DELETE", clearGuild);
on<{ id: string }>("CHANNEL_DELETE", ({ id }) => {
  if (stages().delete(id)) touch(useStageStore);
});
on<StageInstance>("STAGE_INSTANCE_CREATE", (stage) => {
  stages().set(stage.channel_id, stage);
  touch(useStageStore);
});
on<StageInstance>("STAGE_INSTANCE_UPDATE", (stage) => {
  const current = getStage(stage.channel_id);
  if (current?.id !== stage.id) return;
  stages().set(stage.channel_id, { ...current, ...stage });
  touch(useStageStore);
});
on<StageInstance>("STAGE_INSTANCE_DELETE", ({ channel_id, id }) => {
  if (getStage(channel_id)?.id !== id) return;
  stages().delete(channel_id);
  touch(useStageStore);
});
