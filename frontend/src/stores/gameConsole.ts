import { DiscordService } from "@/platform/native";
import { t } from "@/i18n";
import { fetchSettingsConnections } from "./actions/connections";
import { api } from "./actions/messages";
import { defineStore, readJSON, touch, writeJSON, type Versioned } from "./core";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import type { ReadyPayload } from "./normalize";
import { getCurrentUserId } from "./user";
import { useVoiceStateStore } from "./voiceState";

export type Console = "xbox" | "playstation";
export interface ConsoleAccount { id: string; type: Console; linked: boolean }
export interface ConsoleDevice { id: string; name: string; platform: string }
interface Waiting { type: Console; channelId: string; nonce?: string; deviceId: string; commandId: string }
interface Session { session_id: string; client_info?: { os?: string } }
export interface ConsoleNotice { title: string; body: string; code?: number; reconnect?: Console }

interface ConsoleState extends Versioned {
  accounts?: ConsoleAccount[];
  devices?: ConsoleDevice[];
  lastDevice?: string;
  sessions: Map<string, string>;
  remote?: string;
  awaiting?: Waiting;
  notice?: ConsoleNotice;
}

const deviceKey = "GameConsoleStore";
const remoteCommand = 29;
const passcode = 270000, otherUser = 270002, restricted = 270003, power = 270004, relink = 270005;

export const useConsole = defineStore<ConsoleState>(() => ({ v: 0, sessions: new Map(), lastDevice: readJSON<string | undefined>(deviceKey, undefined) }));
const state = () => useConsole.getState();
let timer: ReturnType<typeof setTimeout> | undefined;
let loading = false;

const isConsole = (os: string | undefined): os is Console => os === "xbox" || os === "playstation";

export function consoleVoiceState(session = state().remote) {
  const me = getCurrentUserId();
  if (!me || !session) return;
  for (const scope of useVoiceStateStore.getState().states.values()) {
    const voice = scope.get(me);
    if (voice?.session_id === session) return voice;
  }
}

export const remoteConsole = () => {
  const os = state().sessions.get(state().remote ?? "");
  return isConsole(os) ? os : undefined;
};

function update(patch: Partial<ConsoleState>) {
  useConsole.setState((current) => ({ ...patch, v: current.v + 1 }));
}

function findSession() {
  const { remote, awaiting, sessions } = state();
  if (remote) return;
  for (const [id, os] of sessions) {
    if (!isConsole(os) || awaiting && awaiting.type !== os || !consoleVoiceState(id)) continue;
    clearTimeout(timer);
    update({ remote: id, awaiting: undefined, notice: undefined });
    return;
  }
}

function replaceSessions(list: readonly Session[]) {
  const sessions = new Map<string, string>();
  for (const { session_id: id, client_info: info } of list) if (id && info?.os) sessions.set(id, info.os);
  const { remote } = state();
  update({ sessions });
  if (remote && !sessions.has(remote)) void cancelTransfer();
  findSession();
}

export async function loadConsoleAccounts() {
  if (loading || state().accounts) return;
  loading = true;
  const { generation } = useLurkingStore.getState();
  try {
    const rows = await fetchSettingsConnections();
    if (useLurkingStore.getState().generation !== generation) return;
    update({ accounts: rows.flatMap(({ id, type, twoWayLink, revoked }) => isConsole(type) ? [{ id, type, linked: twoWayLink && !revoked }] : []) });
  } finally { loading = false; }
}

export async function loadConsoleDevices() {
  const { devices } = await api<{ devices: ConsoleDevice[] }>("GET", "/consoles/playstation/devices");
  const { lastDevice } = state();
  update({ devices, lastDevice: devices.some((device) => device.id === lastDevice) ? lastDevice : undefined });
}

export function selectConsoleDevice(id: string) {
  writeJSON(deviceKey, id);
  update({ lastDevice: id });
}

export async function cancelTransfer() {
  clearTimeout(timer);
  const { awaiting } = state();
  update({ remote: undefined, awaiting: undefined });
  if (!awaiting) return;
  const { type, deviceId, commandId, nonce } = awaiting;
  const requests = [api("DELETE", `/consoles/${type}/devices/${deviceId}/commands/${commandId}`)];
  if (nonce) requests.push(api("DELETE", `/consoles/connect-request/${nonce}`));
  try { await Promise.all(requests); }
  catch { update({ notice: { title: t("LNhXcL"), body: t("QnKxtP") } }); }
}

function waitForConsole(duration: number, silent: boolean) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    void cancelTransfer();
    if (!silent) update({ notice: { title: t("wGMxr3"), body: t("i5k8b5") } });
  }, duration);
}

export async function transferToPlayStation(channel: { id: string; guild_id?: string | null }, deviceId: string, inCall: boolean) {
  await cancelTransfer();
  const { generation } = useLurkingStore.getState();
  const nonce = await api<{ nonce: string }>("POST", "/consoles/connect-request", {
    analytics_properties: { handoff_type: inCall ? "TRANSFER_EXISTING_CALL" : "CREATE_NEW_CALL" },
  }).then((request) => request.nonce, () => undefined);
  const command = await api<{ id: string }>("POST", `/consoles/playstation/devices/${deviceId}/commands`, {
    command: "connect_voice", channel_id: channel.id, guild_id: channel.guild_id, nonce,
  });
  if (useLurkingStore.getState().generation !== generation) return;
  update({ awaiting: { type: "playstation", channelId: channel.id, nonce, deviceId, commandId: command.id }, notice: undefined });
  waitForConsole(60_000, false);
  findSession();
}

function sendRemote(payload: Record<string, unknown>) {
  const { remote } = state();
  return remote ? DiscordService.gatewaySend(remoteCommand, { target_session_id: remote, payload }) : Promise.resolve();
}

export const setRemoteAudio = (muted: boolean, deafened: boolean) =>
  sendRemote({ type: "VOICE_STATE_UPDATE", self_mute: muted, self_deaf: deafened });

export async function disconnectConsole() {
  await sendRemote({ type: "DISCONNECT" });
  await cancelTransfer();
}

function commandNotice(code: number, result: string, device: { platform: string; name: string }): ConsoleNotice | undefined {
  const deviceType = device.platform, deviceName = device.name;
  if (result === "n/a") return code === passcode ? { title: t("KchfhO", { deviceType }), body: t("21ndz7", { deviceName }), code } : undefined;
  switch (code) {
    case restricted: return { title: t("GSZ+HI"), body: t("cYX/3E", { deviceType }), code };
    case power: return { title: t("akd6Sx", { deviceType }), body: t("RyOvpJ", { deviceName }), code };
    case otherUser: return { title: t("M6Vzat", { deviceType }), body: t("InKtnC", { deviceName }), code };
    case relink: return { title: t("QL1y93"), body: t("D18eZu", { deviceType }), code, reconnect: "playstation" };
    default: return { title: t("QL1y93"), body: t("6ZyNH/", { deviceName }), code };
  }
}

on<{ id: string; result?: string; error?: { code: number } | null }>("CONSOLE_COMMAND_UPDATE", ({ id, result, error }) => {
  const { awaiting, devices } = state();
  if (!error || result !== "failed" && result !== "n/a" || awaiting?.commandId !== id) return;
  const unknown = { platform: t("UQMV/E"), name: t("UQMV/E") };
  const notice = commandNotice(error.code, result, devices?.find((device) => device.id === awaiting.deviceId) ?? unknown);
  if (notice) update({ notice });
  if (error.code === passcode) waitForConsole(180_000, true);
  else if (result === "failed") void cancelTransfer();
});

on<ReadyPayload>("READY", ({ sessions }) => {
  clearTimeout(timer);
  update({ accounts: undefined, devices: undefined, remote: undefined, awaiting: undefined, notice: undefined });
  replaceSessions(sessions ?? []);
});
on<Session[]>("SESSIONS_REPLACE", replaceSessions);
on("USER_CONNECTIONS_UPDATE", () => { update({ accounts: undefined }); });
on("LOGOUT", () => clearTimeout(timer));
on("CURRENT_VOICE_CHANGE", findSession);

export function dismissConsoleNotice() {
  state().notice = undefined;
  touch(useConsole);
}
