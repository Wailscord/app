import type { ConsoleProvider } from "../consoleConnectionAuthorization";
import { api, DiscordAPIError } from "./messages";
import { privatePanelSession } from "./privatePanelSession";
import { t } from "@/i18n";

export interface DeviceRequest {
  userCode: string;
  clientId: string;
  scopes: string[];
  twoWayLinkCode?: string | null;
}

export const userCodeLength = 8;
const consoles: Record<string, ConsoleProvider> = { "1008890872156405890": "playstation" };
export const isPlayStation = (clientId: string) => Object.hasOwn(consoles, clientId);

export function verifyDeviceCode(mounted: () => boolean, userCode: string): Promise<DeviceRequest> {
  const session = privatePanelSession(mounted);
  return api<{ client_id: string; scopes: string[]; two_way_link_code?: string | null }>("POST", "/oauth2/device/verify", { user_code: userCode },
    undefined, undefined, undefined, session.assertCurrent).then((row) => {
    session.assertCurrent();
    return { userCode, clientId: row.client_id, scopes: row.scopes, twoWayLinkCode: row.two_way_link_code };
  });
}

export function deviceCodeError(error: unknown) {
  const status = error instanceof DiscordAPIError ? error.status : 0;
  return t(status === 429 ? "BPmZvj" : status === 400 || status === 404 ? "aWa1Pw" : "JNQRU4");
}

const finish = (body: Record<string, unknown>) => api("POST", "/oauth2/device/finish", body);

function reportFailure(userCode: string, code: number, source: "authorize" | "callback") {
  return finish({ user_code: userCode, result: "two_way_link_error", error_code: code, error_source: source }).catch(() => undefined);
}

async function linkConsole({ clientId, twoWayLinkCode, userCode }: DeviceRequest) {
  const provider = consoles[clientId];
  let source: "authorize" | "callback" = "authorize";
  if (!provider) {
    await reportFailure(userCode, 1, source);
    throw new Error("Unsupported device");
  }
  try {
    const { url } = await api<{ url: string }>("GET", `/connections/${provider}/authorize`, undefined,
      { two_way_user_code: [userCode], two_way_link_type: ["device_code"], two_way_link: ["true"] });
    const state = URL.parse(url)?.searchParams.get("state");
    if (!state) throw new DiscordAPIError(0, { code: 2 });
    source = "callback";
    await api("POST", `/connections/${provider}/callback`, { code: twoWayLinkCode, state, insecure: false, friend_sync: false });
  } catch (error) {
    await reportFailure(userCode, error instanceof DiscordAPIError ? error.code ?? 0 : 0, source);
    throw error;
  }
}

export async function denyDevice({ userCode }: DeviceRequest) {
  await finish({ user_code: userCode, result: "denied" }).catch(() => undefined);
}

export async function approveDevice(request: DeviceRequest) {
  if (request.twoWayLinkCode == null) await finish({ user_code: request.userCode, result: "granted" });
  else await linkConsole(request);
}
