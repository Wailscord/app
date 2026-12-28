import { useEffect } from "react";
import { useDeadline } from "@/components/common/useDeadline";
import type { Message } from "@/discord/types";
import { fetchGuide } from "@/views/guilds/guide";
import { getChannel, isForumLike } from "../channel";
import { useAccess } from "../channelAccess";
import { defineStore, touch } from "../core";
import { on } from "../dispatcher";
import { canViewCommunity, guideEnd, isGuideNewcomer } from "../guildPages";
import { getMember, useMember } from "../member";
import { getRolePreview } from "../rolePreview";
import { getCurrentUserId } from "../user";
import type { GuideEmoji } from "./serverOnboardingGuide";
import { privatePanelSession } from "./privatePanelSession";

const STARTED = 1 << 5, COMPLETED = 1 << 6;
const VIEW = 0;
const CHAT = 1;

export interface MemberActions {
  account: string;
  steps: { channelId: string; type: number; title: string; emoji?: GuideEmoji | null }[];
  completed: Set<string>;
}

export const useMemberActions = defineStore(() => ({ v: 0, guilds: new Map<string, MemberActions>() }));
const loading = new Set<string>();

export function getMemberActions(guildId: string): MemberActions | undefined {
  const entry = useMemberActions.getState().guilds.get(guildId);
  return entry?.account === getCurrentUserId() ? entry : undefined;
}

function eligible(guildId: string) {
  return isGuideNewcomer(getMember(guildId, getCurrentUserId())) && !getRolePreview(guildId) && canViewCommunity(guildId, "@home");
}

export function useNewcomerActions(guildId: string): MemberActions | undefined {
  const entry = useMemberActions(() => getMemberActions(guildId));
  useMemberActions((state) => state.v);
  const active = useAccess(() => eligible(guildId));
  const member = useMember(guildId, getCurrentUserId());
  useDeadline(active ? guideEnd(member) : Infinity);
  return active ? entry : undefined;
}

export async function loadMemberActions(guildId: string): Promise<MemberActions | undefined> {
  const account = getCurrentUserId();
  if (!account || !eligible(guildId)) return;
  const known = getMemberActions(guildId);
  if (known || loading.has(guildId)) return known;
  loading.add(guildId);
  try {
    const session = privatePanelSession(() => eligible(guildId));
    const started = ((getMember(guildId, account)?.flags ?? 0) & STARTED) !== 0;
    const [guide, progress] = await Promise.all([
      fetchGuide(guildId, account),
      started ? session.request<{ channel_actions?: Record<string, { completed?: boolean }> } | null>("GET", `/guilds/${guildId}/new-member-actions`) : null,
    ]);
    session.assertCurrent();
    const entry: MemberActions = {
      account,
      steps: (guide?.new_member_actions ?? []).map((step) => ({ channelId: step.channel_id, type: step.action_type ?? VIEW, title: step.title, emoji: step.emoji })),
      completed: new Set(Object.entries(progress?.channel_actions ?? {}).flatMap(([id, step]) => step.completed ? id : [])),
    };
    useMemberActions.getState().guilds.set(guildId, entry);
    touch(useMemberActions);
    return entry;
  } catch {
    return;
  } finally {
    loading.delete(guildId);
  }
}

async function complete(guildId: string, channelId: string, type: number) {
  const entry = await loadMemberActions(guildId);
  if (!entry || entry.completed.has(channelId) || !entry.steps.some((step) => step.channelId === channelId && step.type === type)) return;
  entry.completed.add(channelId);
  touch(useMemberActions);
  await privatePanelSession(() => eligible(guildId)).request("POST", `/guilds/${guildId}/new-member-action/${channelId}`).catch(() => {});
}

export function useMemberActionProgress(guildId: string, channelId: string | null | undefined) {
  const entry = useNewcomerActions(guildId);
  useEffect(() => { void loadMemberActions(guildId); }, [guildId]);
  useEffect(() => {
    if (channelId && getChannel(channelId)?.guild_id === guildId) void complete(guildId, channelId, VIEW);
  }, [guildId, channelId]);
  return entry;
}

let celebrated = new Set<string>();
on(["READY", "LOGOUT"], () => { celebrated = new Set(); });
on<{ guild_id: string; user?: { id: string }; user_id?: string; flags?: number }>("GUILD_MEMBER_UPDATE", ({ guild_id, user, user_id = user?.id, flags }) => {
  if (user_id !== getCurrentUserId() || celebrated.has(guild_id) || !((flags ?? 0) & COMPLETED)) return;
  celebrated.add(guild_id);
  const total = getMemberActions(guild_id)?.steps.length;
  if (total) void import("@/views/guilds/StarterCelebration").then(({ openStarterCelebration }) => openStarterCelebration(total));
});

on<Message & { guild_id?: string }>("MESSAGE_CREATE", (message) => {
  if (!message.guild_id || message.author.id !== getCurrentUserId()) return;
  const parent = getChannel(getChannel(message.channel_id)?.parent_id);
  if (parent && isForumLike(parent)) void complete(message.guild_id, parent.id, CHAT);
  void complete(message.guild_id, message.channel_id, CHAT);
});
