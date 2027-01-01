import type { MessageKey } from "@/i18n";
import { defineStore, touch } from "../core";
import { on } from "../dispatcher";
import { useExperimentBucket } from "../experiments";
import { api, DiscordAPIError } from "./messages";
import type { Organization } from "./serverLinkedGamePolicy";

const FRESH = 5 * 60_000;
const CHARACTERS_FRESH = 60_000;
const RETRIES = 5;

export const JOINED = 1;
export const MULTIPLE_CHARACTERS = 2;
export const JoinFailure = { ALREADY_JOINED: 1, OTHER_ORGANIZATION: 2, FULL: 3 } as const;
export const ServerJoin = { NEW_MEMBER: 1, ALREADY_MEMBER: 2, PENDING: 3, APPLICATION: 4, FAILED: 5 } as const;

export interface OrganizationInvite {
  code: string;
  inviter_id?: string | null;
  accepted?: boolean;
  guild: { id: string; name: string; icon?: string | null; approximate_member_count?: number | null; approximate_presence_count?: number | null };
  application: { id: string; name: string; icon_url?: string | null };
  game_organization: Organization & { description?: string | null };
  application_config: { display_noun: "GUILD" | "CLAN" | "ALLIANCE"; character_mode: number };
}

export interface Character { id: string; name: string; eligible: boolean; description?: string | null; icon_url?: string | null }

export interface JoinResult {
  game_organization_join_status: number;
  game_organization_join_failure_reason?: number | null;
  guild_join_status?: number | null;
}

const initial = () => ({
  v: 0, invites: new Map<string, OrganizationInvite | null>(), characters: new Map<string, Character[]>(), checking: new Set<string>(),
});
export const useOrganizationInvites = defineStore(initial);
const loadedAt = new Map<string, number>();
const charactersAt = new Map<string, number>();
const loading = new Set<string>();
const retries = new Map<string, ReturnType<typeof setTimeout>>();
let session = 0;

on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => {
  session++;
  for (const timer of retries.values()) clearTimeout(timer);
  for (const map of [loadedAt, charactersAt, loading, retries]) map.clear();
  useOrganizationInvites.setState({ ...initial(), v: useOrganizationInvites.getState().v + 1 });
});

export const useOrganizationInvitesEnabled = () => useExperimentBucket("2026-09-linked-game-org-invites-dev") === 1;

const retryable = (error: unknown) => error instanceof DiscordAPIError && (error.status === 429 || error.status >= 500 && error.status !== 503);

function usable(raw: OrganizationInvite, code: string) {
  return raw?.code === code && !!raw.guild?.id && !!raw.application?.id && !!raw.game_organization?.name && !!raw.application_config;
}

function publish(code: string, invite: OrganizationInvite | null) {
  useOrganizationInvites.getState().invites.set(code, invite);
  touch(useOrganizationInvites);
}

export async function loadOrganizationInvite(code: string, visible: () => boolean, attempt = 0): Promise<void> {
  if (!visible() || loading.has(code) || retries.has(code) || Date.now() - (loadedAt.get(code) ?? 0) < FRESH) return;
  const started = session;
  loading.add(code);
  try {
    const invite = await api<OrganizationInvite>("GET", `/game-organization-invites/${code}`);
    if (started !== session) return;
    publish(code, usable(invite, code) ? invite : null);
    loadedAt.set(code, Date.now());
  } catch (error) {
    if (started !== session) return;
    const known = useOrganizationInvites.getState().invites.get(code);
    if (!known || error instanceof DiscordAPIError && error.status === 404) publish(code, null);
    if (!retryable(error) || attempt >= RETRIES) loadedAt.set(code, Date.now());
    else retries.set(code, setTimeout(() => {
      retries.delete(code);
      void loadOrganizationInvite(code, visible, attempt + 1);
    }, Math.min(5_000, 500 * 2 ** attempt * (1 + Math.random()))));
  } finally { if (started === session) loading.delete(code); }
}

async function loadCharacters(code: string) {
  const { characters } = useOrganizationInvites.getState();
  if (characters.has(code) && Date.now() - (charactersAt.get(code) ?? 0) < CHARACTERS_FRESH) return characters.get(code);
  const { characters: rows } = await api<{ characters: Character[] }>("GET", `/game-organization-invites/${code}/characters`);
  return rows;
}

export type JoinProblem = "characters" | "error";

export async function checkCharacters(code: string): Promise<JoinProblem | "ready" | undefined> {
  const state = useOrganizationInvites.getState();
  const invite = state.invites.get(code);
  if (!invite || state.checking.has(code)) return;
  if (invite.application_config.character_mode !== MULTIPLE_CHARACTERS) return "ready";
  const started = session;
  state.checking.add(code);
  touch(useOrganizationInvites);
  let rows: Character[] | undefined;
  try { rows = await loadCharacters(code); } catch { rows = undefined; }
  if (started !== session) return;
  state.checking.delete(code);
  if (rows) { state.characters.set(code, rows); charactersAt.set(code, Date.now()); }
  touch(useOrganizationInvites);
  return !rows ? "error" : rows.length ? "ready" : "characters";
}

export async function acceptOrganizationInvite(code: string, character?: Character): Promise<JoinResult> {
  const started = session;
  const result = await api<JoinResult>("POST", `/game-organization-invites/${code}/join`, { character_id: character?.id });
  if (started !== session) throw new DOMException("The Discord session changed", "AbortError");
  const invite = useOrganizationInvites.getState().invites.get(code);
  if (invite && result.game_organization_join_status === JOINED) publish(code, { ...invite, accepted: true });
  return result;
}

interface Outcome { title: MessageKey; subtitle: MessageKey; serverLink?: boolean }

export function joinFailureCopy(reason: number | null | undefined, inServer: boolean): Outcome {
  switch (reason) {
    case JoinFailure.ALREADY_JOINED: return { title: "1PMPYk", subtitle: inServer ? "Y9O92D" : "6jk81f", serverLink: inServer };
    case JoinFailure.OTHER_ORGANIZATION: return { title: "vSlR1j", subtitle: "kvDHqp" };
    case JoinFailure.FULL: return { title: "/7Gy4g", subtitle: "8TGo9L" };
    default: return { title: "sXbaMb", subtitle: "OGYgMi" };
  }
}

export function serverJoinStatus(result: JoinResult, inServer: boolean) {
  const status = result.guild_join_status;
  return inServer && (status == null || status === ServerJoin.FAILED) ? ServerJoin.ALREADY_MEMBER : status;
}
