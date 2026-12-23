import { defineStore, readJSON, touch, writeJSON } from "./core";
import { on } from "./dispatcher";
import { DiscordService } from "@/platform/native";
import { api } from "./actions/messages";
import type { ReadyPayload } from "./normalize";
import { getCurrentUserId } from "./user";

interface State {
  v: number;
  account: string;
  devices: Map<string, Map<string, number>>;
  temporary: Map<string, string>;
  persistent: boolean;
}

const PERSISTENT = "wailscord-voice-key";
interface SavedKey { enabled: boolean; registered?: string }
const savedKey = () => readJSON<SavedKey>(PERSISTENT, { enabled: false });

export const useVoiceVerification = defineStore<State>(() => ({ v: 0, account: "", devices: new Map(), temporary: new Map(), persistent: savedKey().enabled }));

const storage = (account: string) => `wailscord-voice-verified:${account}`;

on<ReadyPayload>("READY", ({ user }) => {
  const saved = readJSON<Record<string, Record<string, number>> | null>(storage(user.id), null) ?? {};
  const devices = new Map(Object.entries(saved).map(([id, keys]) => [id, new Map(Object.entries(keys))]));
  const { account, temporary } = useVoiceVerification.getState();
  useVoiceVerification.setState({ account: user.id, devices, temporary: account === user.id ? temporary : new Map() });
  touch(useVoiceVerification);
});

function save() {
  const { account, devices } = useVoiceVerification.getState();
  touch(useVoiceVerification);
  writeJSON(storage(account), Object.fromEntries([...devices].map(([id, keys]) => [id, Object.fromEntries(keys)])));
}

const editable = (account: string) => account === useVoiceVerification.getState().account && account === getCurrentUserId();

export function isKeyVerified(user: string, key: string | undefined) {
  const { devices, temporary } = useVoiceVerification.getState();
  return !!key && (temporary.get(user) === key || !!devices.get(user)?.has(key));
}

export function verifyKey(account: string, user: string, key: string, persistent: boolean) {
  if (!editable(account)) return;
  const { devices, temporary } = useVoiceVerification.getState();
  if (!persistent) {
    temporary.set(user, key);
    return touch(useVoiceVerification);
  }
  const keys = devices.get(user) ?? new Map<string, number>();
  devices.set(user, keys.set(key, Date.now()));
  save();
}

export function clearVerification(account: string, user: string, key?: string) {
  if (!editable(account)) return;
  const { devices, temporary } = useVoiceVerification.getState();
  if (key && temporary.get(user) === key) temporary.delete(user);
  const keys = devices.get(user);
  if (key) keys?.delete(key);
  if (!key || !keys?.size) devices.delete(user);
  save();
}

const encoded = (bytes: string) => `data:application/octet-stream;base64,${bytes}`;

export async function matchesAccount(user: string, key: string) {
  try {
    const result = await api<{ is_match?: boolean }>("POST", `/voice/${user}/match-public-key`, { public_key: encoded(key), key_version: 1 });
    return result?.is_match === true;
  } catch { return false; }
}

function setPersistent(enabled: boolean, registered = savedKey().registered) {
  writeJSON(PERSISTENT, { enabled, registered } satisfies SavedKey);
  useVoiceVerification.setState({ persistent: enabled });
}

export async function registerVoiceKey(account: string) {
  const { key, signature } = await DiscordService.useVoiceKey(account);
  if (savedKey().registered === key) return matchesAccount(account, key);
  await api("PUT", "/voice/public-keys", { public_key: encoded(key), signature: encoded(signature), key_version: 1 });
  if (editable(account)) setPersistent(useVoiceVerification.getState().persistent, key);
  return true;
}

export async function changePersistentCodes(account: string, enabled: boolean) {
  setPersistent(enabled);
  if (!enabled) return DiscordService.forgetVoiceKey(account);
  try { await registerVoiceKey(account); }
  catch (error) {
    setPersistent(false);
    await DiscordService.forgetVoiceKey(account);
    throw error;
  }
}
