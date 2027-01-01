import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CaptchaProps } from "@/screens/Login/Captcha";
import "@/views/menus/captcha";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { getServerWelcome, getServerWelcomeAvailable, loadServerWelcome } from "../serverWelcome";
import { recommendedChannel, saveServerWelcome, welcomeChannel } from "./serverWelcome";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
const popup = vi.hoisted(() => ({ current: null as CaptchaProps | null }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));
vi.mock("@/views/menus/shared", () => ({
  openModal: (render: () => ReactElement<{ onClose(): void; children: ReactElement<CaptchaProps> }>) => {
    const { onClose, children } = render().props;
    popup.current = { ...children.props, onCancel: onClose };
    return () => { popup.current = null; };
  },
}));

const id = "716803198156800000", other = "716803198156800001", path = `/guilds/${id}/welcome-screen`;
const enabled = "WELCOME_SCREEN_ENABLED";
const intro = { channel_id: "10", description: "Introduce yourself", emoji_id: "88", emoji_name: "greet" };
const help = { channel_id: "11", description: "Ask a question", emoji_id: null, emoji_name: null };
const initial = { description: "Garden", welcome_channels: [intro, help] };
const reversed = { welcome_channels: [help, intro] };
const mounted = () => true;
const result = (body: unknown) => ({ status: 200, body });

function ready() {
  emit("READY", { user: { id: "1", nsfw_allowed: true }, session_id: "desktop", auth_session_id_hash: "account",
    guilds: [id, other].map((guild, index) => ({
      id: guild, owner_id: "2", features: ["COMMUNITY", enabled], name: "Garden",
      channels: (index ? ["12"] : ["10", "11"]).map((channel) => ({ id: channel, guild_id: guild, type: 0, name: "chat" })),
      roles: [{ id: guild, permissions: String(P.MANAGE_GUILD | P.VIEW_CHANNEL) }],
      members: [{ user_id: "1", roles: [], joined_at: "2026-01-01" }],
    })),
  });
}

async function open() {
  service.request.mockResolvedValueOnce(result(initial));
  await loadServerWelcome(id, mounted);
  const guild = getGuild(id), screen = getServerWelcome(id);
  if (!guild || !screen) throw new Error("Missing test screen");
  service.request.mockClear();
  return { guild, screen };
}

beforeEach(() => {
  ready();
  service.request.mockReset();
  service.requestWithOptions.mockReset();
  prompt.mockReset();
});
afterEach(() => { popup.current?.onCancel(); emit("LOGOUT", {}); });

test("prefetch requires eligible management access and a nonempty screen, including when disabled", async () => {
  for (const features of [[], ["COMMUNITY", "GUILD_SERVER_GUIDE"]]) {
    emit("GUILD_UPDATE", { id, features });
    await loadServerWelcome(id, mounted);
  }
  emit("GUILD_UPDATE", { id, features: ["COMMUNITY"], mfa_level: 1 });
  await loadServerWelcome(id, mounted);
  expect(service.request).not.toHaveBeenCalled();
  emit("GUILD_UPDATE", { id, mfa_level: 0 });
  service.request.mockResolvedValueOnce(result({ description: null, welcome_channels: [] })).mockResolvedValueOnce(result(initial));
  await loadServerWelcome(id, mounted);
  expect(getServerWelcomeAvailable(id)).toBe(false);
  await loadServerWelcome(id, mounted);
  expect(getServerWelcomeAvailable(id)).toBe(true);
  expect(getServerWelcomeAvailable(other)).toBe(false);
});

test("a late fetch cannot undo a removal, leak a different guild's screen or survive reconnect", async () => {
  service.request.mockResolvedValueOnce(result(initial)).mockResolvedValueOnce(result({ description: null, welcome_channels: [] }));
  await Promise.all([loadServerWelcome(id, mounted), loadServerWelcome(id, mounted)]);
  expect(getServerWelcomeAvailable(id)).toBe(false);
  service.request.mockResolvedValueOnce(result(initial)).mockResolvedValueOnce(result({ ...initial, guild_id: other }));
  await loadServerWelcome(other, mounted);
  await loadServerWelcome(id, mounted);
  expect(getServerWelcomeAvailable(other)).toBe(false);
  expect(getServerWelcomeAvailable(id)).toBe(false);
  service.request.mockResolvedValueOnce(result(initial));
  const pending = loadServerWelcome(id, mounted);
  ready();
  await pending;
  expect(getServerWelcome(id)).toBeUndefined();
});

test("reordering preserves emoji metadata, retries the reviewed draft and rejects stale edits", async () => {
  const { guild, screen } = await open();
  service.request.mockResolvedValueOnce({ status: 400, body: {} }).mockResolvedValueOnce(result({ ...initial, ...reversed }));
  await expect(saveServerWelcome(guild, screen, reversed, mounted)).rejects.toThrow();
  expect(getServerWelcome(id)?.welcome_channels).toEqual(initial.welcome_channels);
  await saveServerWelcome(guild, screen, reversed, mounted, true);
  expect(getServerWelcome(id)?.welcome_channels).toEqual([help, intro]);
  await expect(saveServerWelcome(guild, screen, { enabled: false }, mounted)).rejects.toThrow();
  expect(service.request.mock.calls).toEqual([
    ["PATCH", path, null, reversed], ["PATCH", path, null, { ...reversed, description: "Garden", enabled: true }],
  ]);
});

test("invalid recommendations can be removed, and removing the last also disables the screen", async () => {
  const { guild, screen } = await open();
  emit("GUILD_UPDATE", { id, owner_id: "1" });
  emit("CHANNEL_UPDATE", { id: "11", guild_id: id, type: 0, permission_overwrites: [{ id, type: 0, deny: String(P.VIEW_CHANNEL), allow: "0" }] });
  expect(recommendedChannel(id, "11")).toBeUndefined();
  expect(welcomeChannel(id, "11")?.id).toBe("11");
  expect(welcomeChannel(id, "12")).toBeUndefined();
  await expect(saveServerWelcome(guild, screen, reversed, mounted)).rejects.toThrow();
  await expect(saveServerWelcome(guild, screen, { welcome_channels: [{ ...intro, description: "Modified" }] }, mounted)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  const one = { welcome_channels: [intro] };
  service.request.mockResolvedValueOnce(result({ ...initial, ...one })).mockResolvedValueOnce(result({ ...initial, welcome_channels: [] }));
  await saveServerWelcome(guild, screen, one, mounted);
  const updated = getServerWelcome(id);
  if (!updated) throw new Error("Missing saved screen");
  await saveServerWelcome(guild, updated, { welcome_channels: [] }, mounted);
  expect(service.request.mock.calls).toEqual([["PATCH", path, null, one], ["PATCH", path, null, { welcome_channels: [], enabled: false }]]);
  expect(getGuild(id)?.features).toEqual(["COMMUNITY"]);
  expect(getServerWelcomeAvailable(id)).toBe(false);
});

test("closing the editor and replacing the session discard pending writes", async () => {
  const { guild, screen } = await open();
  let live = true;
  service.request.mockResolvedValue(result(initial));
  const pending = saveServerWelcome(guild, screen, { enabled: false }, () => live);
  live = false;
  await expect(pending).rejects.toThrow();
  expect(getGuild(id)?.features).toContain(enabled);
  const replacement = saveServerWelcome(guild, screen, { enabled: false }, mounted);
  ready();
  await expect(replacement).rejects.toThrow();
  expect(getServerWelcome(id)).toBeUndefined();
  expect(getGuild(id)?.features).toContain(enabled);
});

test("reauthentication discards the old draft before a new session can submit it", async () => {
  const { guild, screen } = await open();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  await expect(saveServerWelcome(guild, screen, reversed, mounted)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  expect(getServerWelcome(id)).toBeUndefined();
});

test("losing Manage Server during MFA cancels replay even if access returns", async () => {
  const { guild, screen } = await open();
  const ticket = "offline-prompt";
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (_challenge, verify) => {
    for (const permissions of [P.VIEW_CHANNEL, P.MANAGE_GUILD | P.VIEW_CHANNEL]) {
      emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { id, permissions: String(permissions) } });
    }
    return verify({ ticket, mfa_type: "totp", data: "offline" });
  });
  await expect(saveServerWelcome(guild, screen, { enabled: false }, mounted)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", path, null, { enabled: false });
  expect(prompt).toHaveBeenCalledOnce();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(getServerWelcomeAvailable(id)).toBe(false);
});

test("a channel deleted during CAPTCHA cannot be written back by the retry", async () => {
  const { guild, screen } = await open();
  service.request.mockResolvedValueOnce({ status: 400, body: { captcha_key: ["captcha-required"], captcha_service: "offline" } });
  const pending = saveServerWelcome(guild, screen, reversed, mounted);
  await vi.waitFor(() => expect(popup.current).not.toBeNull());
  emit("CHANNEL_DELETE", { id: "11" });
  popup.current?.onSolved({ key: "offline" });
  await expect(pending).rejects.toThrow();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(getServerWelcome(id)?.welcome_channels).toEqual(initial.welcome_channels);
});
