import { DiscordService } from "@/platform/native";
import { useUserStore } from "../user";
import { api, DiscordAPIError, sendInSession } from "./messages";

interface Session {
  id_hash: string;
  approx_last_used_time?: string;
  client_info?: { os?: string; platform?: string; location?: string; ip?: string };
}

export interface Device {
  hash: string;
  os: string;
  platform?: string;
  location?: string;
  lastUsed?: number;
}

export interface DeviceList {
  readonly session: ReturnType<typeof useUserStore.getState>["authSession"];
  current?: Device;
  others: Device[];
}

const path = "/auth/sessions";

export async function fetchDevices(): Promise<DeviceList> {
  const session = useUserStore.getState().authSession;
  const { user_sessions: rows } = await api<{ user_sessions: Session[] }>("GET", path);
  if (session !== useUserStore.getState().authSession) throw new DOMException("Session changed", "AbortError");
  const seen = new Set<string>();
  const devices: DeviceList = { session, others: [] };
  for (const { id_hash: hash, client_info: info, approx_last_used_time: timestamp } of rows) {
    if (typeof hash !== "string" || !hash.trim() || seen.has(hash)) throw new Error("Invalid device list.");
    seen.add(hash);
    const lastUsed = timestamp ? Date.parse(timestamp) : NaN;
    const device = {
      hash,
      os: info?.os?.trim() ?? "",
      platform: info?.platform,
      location: info?.location ?? info?.ip,
      lastUsed: Number.isFinite(lastUsed) ? lastUsed : undefined,
    };
    if (hash === session?.hash) devices.current = device;
    else devices.others.push(device);
  }
  devices.others.sort((a, b) => (b.lastUsed ?? 0) - (a.lastUsed ?? 0));
  return devices;
}

export async function logoutDevices(devices: DeviceList, target?: Device, signal?: AbortSignal): Promise<DeviceList> {
  const { current, session, others } = devices;
  if (!current || session !== useUserStore.getState().authSession || current.hash !== session?.hash ||
      (target && !others.includes(target)) || !others.length || others.some((row) => row.hash === current.hash)) {
    throw new Error("Refresh your devices before logging out.");
  }
  const hashes = target ? [target.hash] : others.map((row) => row.hash);
  const assertCurrent = () => {
    if (session !== useUserStore.getState().authSession) throw new DOMException("Session changed", "AbortError");
  };
  const result = await sendInSession(({ captcha, mfa }) =>
    DiscordService.logoutDevices(current.hash, hashes, mfa, captcha), assertCurrent, signal);
  signal?.throwIfAborted();
  assertCurrent();
  if (result.status < 200 || result.status >= 300) throw new DiscordAPIError(result.status, result.body ?? {});
  return { session, current, others: target ? others.filter((device) => device !== target) : [] };
}
