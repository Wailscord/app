import type { VoiceState } from "@/discord/types";
import { createMemo, defineStore, getOrCreate, touch, type Versioned } from "./core";
import { emit, on } from "./dispatcher";
import { normalizeGuild, normalizeReady, type CallState, type GatewayGuild, type PassiveUpdate, type ReadyPayload, type ReadySupplemental } from "./normalize";
import { getCurrentUserId } from "./user";

export interface IncomingRing {
  accountId: string;
  channelId: string;
  messageId: string | null;
  handled?: boolean;
}

interface VoiceStateState extends Versioned {
  states: Map<string, Map<string, VoiceState>>;
  calls: Map<string, CallState>;
  rings: IncomingRing[];
}

export const useVoiceStateStore = defineStore<VoiceStateState>(() => ({ v: 0, states: new Map(), calls: new Map(), rings: [] }));

const state = () => useVoiceStateStore.getState();
const memo = createMemo<VoiceState[]>();

function remove(scope: string, userId: string): void {
  const bucket = state().states.get(scope);
  if (!bucket?.delete(userId)) return;
  if (bucket.size === 0) state().states.delete(scope);
  if (userId === getCurrentUserId()) emit("CURRENT_VOICE_CHANGE", null);
  touch(useVoiceStateStore);
}

function put(v: VoiceState): void {
  const scope = v.guild_id ?? "@me";
  if (v.channel_id == null) return remove(scope, v.user_id);
  getOrCreate(state().states, scope, () => new Map<string, VoiceState>()).set(v.user_id, v);
  if (v.user_id === getCurrentUserId()) {
    if (scope === "@me") {
      const call = state().calls.get(v.channel_id);
      if (call?.incoming) saveCall({ ...call, incoming: false });
    }
    emit("CURRENT_VOICE_CHANGE", null);
  }
  touch(useVoiceStateStore);
}

function clearGuild(id: string): void {
  if (state().states.delete(id)) touch(useVoiceStateStore);
}

export function getVoiceState(guildId: string | null | undefined, userId: string): VoiceState | undefined {
  return state().states.get(guildId ?? "@me")?.get(userId);
}

const byUser = createMemo<Map<string, VoiceState>>();

export function getDiscoverableVoiceState(userId: string): VoiceState | undefined {
  const { v, states } = state();
  return byUser("discoverable", [v], () => {
    const result = new Map<string, VoiceState>();
    for (const scope of states.values()) {
      for (const [id, voice] of scope) if (voice.discoverable !== false && !result.has(id)) result.set(id, voice);
    }
    return result;
  }).get(userId);
}

export function inVoice() {
  const account = getCurrentUserId();
  if (!account) return false;
  for (const users of state().states.values()) if (users.has(account)) return true;
  return false;
}

export function getVoiceStatesForChannel(channelId: string): VoiceState[] {
  return memo(channelId, [state().v], () => {
    const out: VoiceState[] = [];
    for (const g of state().states.values()) for (const v of g.values()) if (v.channel_id === channelId) out.push(v);
    return out;
  });
}

export const useVoiceStatesForChannel = (channelId: string) => useVoiceStateStore(() => getVoiceStatesForChannel(channelId));
export function useCall(channelId: string) {
  const call = useVoiceStateStore((s) => s.calls.get(channelId));
  const silenced = useVoiceStateStore((s) => s.rings.some((r) => r.channelId === channelId && r.handled));
  return call && silenced ? { ...call, incoming: false } : call;
}

on<ReadyPayload>("READY", (raw) => {
  state().states.clear();
  state().calls.clear();
  state().rings = [];
  for (const call of raw.cached_calls ?? []) saveCall(call);
  for (const g of normalizeReady(raw).guilds) for (const v of g.voiceStates) put(v);
  for (const v of raw.cached_call_voice_states ?? []) put(v);
  touch(useVoiceStateStore);
});

on<ReadySupplemental>("READY_SUPPLEMENTAL", (d) => {
  for (const g of d.guilds ?? []) {
    if (g.voice_states == null) continue;
    clearGuild(g.id);
    for (const v of g.voice_states) put({ ...v, guild_id: g.id });
  }
});

on<GatewayGuild>("GUILD_CREATE", (g) => {
  clearGuild(g.id);
  for (const v of normalizeGuild(g).voiceStates) put(v);
});

on<{ id: string }>("GUILD_DELETE", (g) => clearGuild(g.id));

on<VoiceState>("VOICE_STATE_UPDATE", put);

on<{ voice_states?: VoiceState[] }>("VOICE_STATE_UPDATE_BATCH", (d) => {
  for (const v of d.voice_states ?? []) put(v);
});

on<PassiveUpdate>("PASSIVE_UPDATE_V2", (d) => {
  for (const v of d.updated_voice_states ?? []) put({ ...v, guild_id: d.guild_id });
  for (const id of d.removed_voice_states ?? []) remove(d.guild_id, id);
});

interface CallEvent {
  channel_id: string;
  message_id?: string | null;
  region?: string | null;
  ongoing_rings?: Record<string, unknown> | null;
  ringing?: string[] | null;
  unavailable?: boolean | null;
  voice_states?: VoiceState[] | null;
}

function clearParticipants(channelId: string) {
  const states = state().states.get("@me");
  if (!states) return;
  for (const v of states.values()) if (v.channel_id === channelId) remove("@me", v.user_id);
}

function removeRing(channelId: string) {
  const { rings } = state();
  const index = rings.findIndex((r) => r.channelId === channelId);
  if (index >= 0) state().rings = rings.toSpliced(index, 1);
}

function saveCall(call: CallState) {
  const { channel_id: channelId, message_id: messageId = null } = call;
  const accountId = getCurrentUserId();
  const previous = state().calls.get(channelId);
  state().calls.set(channelId, call);
  if (previous?.incoming) {
    if (call.incoming && (previous.message_id ?? null) === messageId) return;
    removeRing(channelId);
  }
  if (accountId && call.incoming && !call.unavailable) {
    state().rings = [...state().rings, { accountId, channelId, messageId }];
  }
}

export function silenceRing(ring: IncomingRing) {
  const { rings } = state();
  const index = rings.indexOf(ring);
  if (index < 0 || ring.handled) return;
  const handled = { ...ring, handled: true };
  state().rings = rings.with(index, handled);
  touch(useVoiceStateStore);
  return () => {
    const current = state().rings;
    const at = current.indexOf(handled);
    if (at < 0) return false;
    state().rings = current.with(at, ring);
    touch(useVoiceStateStore);
    return true;
  };
}

function updateCall(event: CallEvent, create: boolean) {
  const id = event.channel_id;
  const previous = state().calls.get(id);
  const call: CallState = create || !previous ? { channel_id: id, incoming: false } : { ...previous };
  if (event.message_id !== undefined) call.message_id = event.message_id;
  if (!create && event.unavailable != null) call.unavailable = event.unavailable;
  const replaced = previous && (previous.message_id ?? null) !== (call.message_id ?? null);
  if (replaced) {
    delete call.region;
    delete call.region_updated;
  }
  if (event.region !== undefined) {
    if (previous && !create && !replaced && (previous.region ?? null) !== event.region) call.region_updated = true;
    call.region = event.region;
  }
  const participants = create ? event.voice_states : null;
  if (participants != null || replaced) clearParticipants(id);
  const me = getCurrentUserId();
  if (replaced || !me || call.unavailable) {
    call.incoming = false;
    delete call.ringing;
  }
  if (me && !call.unavailable) {
    const targets = event.ongoing_rings;
    if (targets != null) {
      call.incoming = Object.hasOwn(targets, me) && targets[me] != null;
      call.ringing = Object.keys(targets).filter((id) => id !== me && targets[id] != null);
    } else if (targets === undefined && event.ringing != null) {
      call.incoming = event.ringing.includes(me);
      call.ringing = event.ringing.filter((id) => id !== me);
    }
    if (getVoiceState(null, me)?.channel_id === id) call.incoming = false;
    if (call.incoming) delete call.ringing;
  }
  saveCall(call);
  if (participants) {
    for (const v of participants) if (v.channel_id === id && v.guild_id == null) put(v);
  }
  touch(useVoiceStateStore);
}

function endCall(id: string, unavailable = false) {
  clearParticipants(id);
  const call = state().calls.get(id);
  if (!call) return;
  removeRing(id);
  if (unavailable) state().calls.set(id, { ...call, incoming: false, ringing: undefined, unavailable: true });
  else state().calls.delete(id);
  touch(useVoiceStateStore);
}

on<CallEvent>("CALL_CREATE", (event) => updateCall(event, true));
on<CallEvent>("CALL_UPDATE", (event) => updateCall(event, false));
on<CallEvent>("CALL_DELETE", (event) => endCall(event.channel_id, event.unavailable === true));
on<{ id: string }>("CHANNEL_DELETE", ({ id }) => endCall(id));
on("CONNECTION_CLOSED", () => {
  state().calls.clear();
  state().rings = [];
  state().states.delete("@me");
  touch(useVoiceStateStore);
});
