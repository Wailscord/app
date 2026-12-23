import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { refreshAttachmentURLs } from "@/markdown/AttachmentLink";
import { emojiAccess } from "@/stores/actions/activityReply";
import { getChannel } from "@/stores/channel";
import { emit } from "@/stores/dispatcher";
import { setDraft } from "@/stores/local";
import { stickerText } from "@/stores/stickerAccess";
import { Permissions } from "@/utils/permissions";
import { useComposerStore } from "@/views/composer/store";
import { submitDraft } from "@/views/composer/submit";
import { loadPickerSettings, orderFavoriteEmojis } from "@/views/expression/pickerSettings";
import type { GifSource, HookName, Hooks, Unsubscribe } from "./api";
import { addHook } from "./hooks";

const service = vi.hoisted(() => ({ sendMessage: vi.fn(), request: vi.fn(), loadFrecencySettings: vi.fn(), updateFrecencySettings: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const removals: Unsubscribe[] = [];
const add = <N extends HookName>(name: N, fn: Hooks[N]) => { removals.push(addHook("test", name, fn)); };
const shark = "400000000000000001", dance = "400000000000000002", vip = "400000000000000003";
const sticker = { id: "302", guild_id: "200", type: 2, format_type: 1, name: "Shark", tags: "fish", description: null };
const allowed = String(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.USE_EXTERNAL_EMOJIS | Permissions.USE_EXTERNAL_STICKERS);
const guild = (id: string, more: object) => ({ id, name: `Server ${id}`, owner_id: "1", joined_at: "2024-01-01", members: [{ user: ME, roles: [] }],
  roles: [{ id, name: "@everyone", permissions: allowed, position: 0 }], channels: [{ id: `${id}1`, type: 0, name: "chat" }], ...more });

beforeEach(() => {
  emit("READY", { user: { ...ME, premium_type: 0 }, session_id: "local", auth_session_id_hash: "original", guilds: [
    guild("100", { emojis: [{ id: dance, name: "dance", animated: true }] }),
    guild("200", { emojis: [{ id: shark, name: "megafish" }, { id: vip, name: "vip", roles: ["9"] }], stickers: [sticker] }),
  ] });
  service.sendMessage.mockImplementation(async (id: string, { content }: { content: string }) => ({ status: 200, body: { id: "907", channel_id: id, author: ME, content, mentions: [] } }));
  service.request.mockResolvedValue({ status: 204, body: null });
  service.loadFrecencySettings.mockResolvedValue({});
  service.updateFrecencySettings.mockResolvedValue(undefined);
});
afterEach(() => {
  for (const remove of removals.splice(0)) remove();
  emit("LOGOUT", null);
  vi.resetAllMocks();
});

function chat() {
  const channel = getChannel("1001");
  if (!channel) throw new Error("Missing channel");
  return channel;
}
const sent = () => service.sendMessage.mock.lastCall?.[1].content;

test("an emoji that needs Nitro is only sent once an extension unlocks it", async () => {
  expect([shark, dance, vip].map((id) => emojiAccess(chat(), id))).toEqual(["nitro", "nitro", "unavailable"]);
  setDraft("1001", ":megafish: :dance: :vip:");
  await submitDraft(chat());
  expect(sent()).toBe(":megafish: :dance: :vip:");
  add("emoji.locked", (_locked, { emoji }) => emoji.type === "custom" && emoji.id !== shark && emoji.id !== dance);
  add("message.content", (content) => content.replace(`<:megafish:${shark}>`, "fish"));
  setDraft("1001", ":megafish: :dance: :vip:");
  await submitDraft(chat());
  expect(sent()).toBe(`fish <a:dance:${dance}> :vip:`);
});

test("a sticker that needs Nitro is sent as the text of an extension", async () => {
  await expect(submitDraft(chat(), { sticker })).resolves.toBe(false);
  expect(service.sendMessage).not.toHaveBeenCalled();
  add("sticker.text", (_text, { sticker: { name } }) => `[${name}]`);
  await submitDraft(chat(), { sticker });
  expect(service.sendMessage.mock.lastCall?.[1]).toMatchObject({ content: "[Shark]" });
  expect(service.sendMessage.mock.lastCall?.[1].sticker_ids ?? []).toEqual([]);
  setDraft("1001", "look");
  useComposerStore.getState().attachSticker("1001", sticker);
  await submitDraft(chat());
  expect(sent()).toBe("look [Shark]");
  expect(useComposerStore.getState().stickers["1001"]).toBeUndefined();
});

test("a sticker the user can send never asks for a text", () => {
  const text = vi.fn(() => "text");
  add("sticker.text", text);
  emit("USER_UPDATE", { ...ME, premium_type: 2 });
  expect(stickerText("1001", sticker)).toBeUndefined();
  expect(text).not.toHaveBeenCalled();
});

test("the GIF source of an extension hears which of its GIFs was sent", async () => {
  const select = vi.fn(async () => undefined);
  add("gif.source", (source): GifSource => ({ ...source, select }));
  await submitDraft(chat(), { gif: "https://tenor.com/view/1", selection: { id: "7", query: "cat" } });
  expect(select).toHaveBeenCalledExactlyOnceWith("7", "cat");
  expect(service.request).not.toHaveBeenCalled();
});

test("sorting favorites keeps those that are not in the order", async () => {
  service.loadFrecencySettings.mockResolvedValue({ favoriteEmojis: { emojis: ["heart", "999", "rocket", "fire"] } });
  orderFavoriteEmojis(["fire", "unknown", "heart", "rocket"]);
  orderFavoriteEmojis(["fire", "heart", "rocket"]);
  await loadPickerSettings();
  expect(service.updateFrecencySettings.mock.calls).toEqual([[ME.id, { favoriteEmojis: { emojis: ["fire", "999", "heart", "rocket"] } }]]);
});

test("only expired links to files are refreshed, up to 50 at once", async () => {
  const file = (name: number, ex: string) => `https://cdn.discordapp.com/attachments/1/2/${name}.png?ex=${ex}&is=1&hm=1`;
  service.request.mockImplementation(async (_method: string, _path: string, _query: unknown, { attachment_urls: urls }: { attachment_urls: string[] }) => ({
    status: 200, body: { refreshed_urls: urls.map((original) => ({ original, refreshed: original.includes("/0.png") ? null : `${original}&new` })) },
  }));
  const valid = file(1000, Math.floor(Date.now() / 1000 + 86_400).toString(16));
  const old = Array.from({ length: 51 }, (_, index) => file(index, "1"));
  const found = await refreshAttachmentURLs([valid, "https://example.com/a.png", ...old]);
  expect(found.slice(0, 4)).toEqual([valid, "https://example.com/a.png", null, `${old[1]}&new`]);
  expect(service.request.mock.calls.map(([, , , body]) => body.attachment_urls.length)).toEqual([50, 1]);
});
